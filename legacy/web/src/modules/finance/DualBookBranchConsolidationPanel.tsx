import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircleOutlined, DeleteOutlined, PlusOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Input, Modal, Select, Switch, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { generalLedgerApi } from '../../api/endpoints';
import { DepartmentSelect } from './FinanceMasterSelects';
import { RelatedPartyAndConsolidationDepthPanel } from './ComplianceAndConsolidationPanels';

const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const fmtVnd = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} ₫`;

export const DualBookBranchConsolidationPanel: React.FC = () => {
  const [activeBook, setActiveBook] = useState<'financial' | 'management'>('financial');
  const [managementBookEnabled, setManagementBookEnabled] = useState(true);
  const [defaultEntryTargetBook, setDefaultEntryTargetBook] = useState<'both' | 'financial' | 'management'>('both');
  const [customFields, setCustomFields] = useState<Array<{ index: number; key: string; label: string; type: string; enabled: boolean }>>([]);
  const [savingConfig, setSavingConfig] = useState(false);

  const [fromDate, setFromDate] = useState(() => `${todayIso().slice(0, 4)}-01-01`);
  const [toDate, setToDate] = useState(() => `${todayIso().slice(0, 4)}-12-31`);
  const [report, setReport] = useState<any | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);

  const [allocModalOpen, setAllocModalOpen] = useState(false);
  const [allocDate, setAllocDate] = useState(todayIso);
  const [allocDesc, setAllocDesc] = useState('Phân bổ chi phí quản lý dùng chung cho các chi nhánh');
  const [allocTotal, setAllocTotal] = useState(0);
  const [allocSourceAcc, setAllocSourceAcc] = useState('6428');
  const [allocTargetAcc, setAllocTargetAcc] = useState('6427');
  const [allocPostGl, setAllocPostGl] = useState(true);
  const [allocBranches, setAllocBranches] = useState<Array<{ id: string; branchCode: string; branchName: string; weight: number }>>([
    { id: crypto.randomUUID(), branchCode: 'HQ', branchName: 'Trụ sở chính', weight: 60 },
    { id: crypto.randomUUID(), branchCode: 'CN-01', branchName: 'Chi nhánh 1', weight: 40 },
  ]);

  const [elimModalOpen, setElimModalOpen] = useState(false);
  const [elimDate, setElimDate] = useState(todayIso);
  const [elimFromBranch, setElimFromBranch] = useState('Trụ sở chính');
  const [elimToBranch, setElimToBranch] = useState('Chi nhánh 1');
  const [elimAmount, setElimAmount] = useState(0);
  const [elimReason, setElimReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoadingReport(true);
    try {
      const [cfgRes, repRes] = await Promise.all([
        generalLedgerApi.getDualBookAndCustomFields(),
        generalLedgerApi.getBranchConsolidationReport({ from: fromDate, to: toDate }),
      ]);
      setActiveBook(cfgRes.data.activeBook || 'financial');
      setManagementBookEnabled(cfgRes.data.managementBookEnabled !== false);
      setDefaultEntryTargetBook(cfgRes.data.defaultEntryTargetBook || 'both');
      setCustomFields(Array.isArray(cfgRes.data.customFields) ? cfgRes.data.customFields : []);
      setReport(repRes.data);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được cấu hình 2 sổ và báo cáo hợp nhất chi nhánh.');
    } finally {
      setLoadingReport(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveDualConfig = async () => {
    setSavingConfig(true);
    try {
      await generalLedgerApi.saveDualBookAndCustomFields({
        activeBook,
        managementBookEnabled,
        defaultEntryTargetBook,
        customFields,
      });
      message.success('Đã lưu cấu hình 2 hệ thống sổ kế toán và 10 trường mở rộng.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được cấu hình 2 sổ.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSubmitAllocation = async () => {
    if (allocTotal <= 0) {
      message.warning('Vui lòng nhập tổng chi phí dùng chung lớn hơn 0.');
      return;
    }
    setSubmitting(true);
    try {
      const { data } = await generalLedgerApi.createBranchAllocation({
        entryDate: allocDate,
        description: allocDesc,
        totalAmountVnd: Number(allocTotal),
        sourceAccount: allocSourceAcc,
        targetAccount: allocTargetAcc,
        postToLedger: allocPostGl,
        branches: allocBranches.map((b) => ({ branchCode: b.branchCode, branchName: b.branchName, weight: Number(b.weight || 0) })),
      });
      message.success(`Đã phân bổ chi phí dùng chung ${data.item?.code || ''}${data.glRecord ? ` và ghi Sổ Cái ${data.glRecord.voucherCode}` : ''}.`);
      setAllocModalOpen(false);
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không phân bổ được chi phí đa chi nhánh.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitElimination = async () => {
    if (!elimFromBranch.trim() || !elimToBranch.trim() || elimAmount <= 0) {
      message.warning('Vui lòng nhập đủ chi nhánh bán, chi nhánh mua và số tiền loại trừ lớn hơn 0.');
      return;
    }
    setSubmitting(true);
    try {
      await generalLedgerApi.createInterbranchElimination({
        entryDate: elimDate,
        fromBranch: elimFromBranch.trim(),
        toBranch: elimToBranch.trim(),
        amountVnd: Number(elimAmount),
        reason: elimReason.trim(),
      });
      message.success('Đã ghi nhận bút toán loại trừ giao dịch nội bộ khi hợp nhất BCTC.');
      setElimModalOpen(false);
      setElimAmount(0);
      setElimReason('');
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được bút toán loại trừ nội bộ.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <Alert
        type="info"
        showIcon
        message="Hệ thống 2 Sổ Kế toán (Tài chính và Quản trị), 10 Trường mở rộng chứng từ và Hợp nhất đa chi nhánh"
        description="Cho phép song hành Sổ Tài chính (nộp Cơ quan Thuế) và Sổ Quản trị (điều hành nội bộ), tùy biến tên 10 trường mở rộng trên chứng từ, phân bổ chi phí dùng chung đa chi nhánh và hợp nhất Kết quả kinh doanh có loại trừ giao dịch nội bộ."
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>1. Cấu hình 2 Sổ Kế toán và 10 Trường mở rộng chứng từ</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <ExportMenuButton
            fileName="Cau_hinh_10_truong_mo_rong"
            title="Cấu hình 10 Trường mở rộng chứng từ"
            getMatrix={() => ({
              headers: ['STT', 'Mã trường', 'Tên hiển thị', 'Kiểu dữ liệu', 'Trạng thái'],
              rows: customFields.map((f) => [f.index, f.key, f.label, f.type === 'currency' ? 'Tiền tệ' : 'Văn bản', f.enabled ? 'Đang bật' : 'Tắt']),
            })}
          />
          <Button
            type="primary"
            icon={<SaveOutlined />}
            loading={savingConfig}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={() => void handleSaveDualConfig()}
          >
            Lưu cấu hình 2 sổ
          </Button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, alignItems: 'end' }}>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Sổ kế toán đang làm việc</div>
          <Select
            value={activeBook}
            style={{ width: '100%' }}
            onChange={(v: any) => setActiveBook(v)}
            options={[
              { value: 'financial', label: 'Sổ Tài chính (Báo cáo Thuế và BCTC)' },
              { value: 'management', label: 'Sổ Quản trị (Điều hành nội bộ)' },
            ]}
          />
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Phạm vi ghi chứng từ mặc định</div>
          <Select
            value={defaultEntryTargetBook}
            style={{ width: '100%' }}
            onChange={(v: any) => setDefaultEntryTargetBook(v)}
            options={[
              { value: 'both', label: 'Ghi đồng thời cả Sổ Tài chính và Sổ Quản trị' },
              { value: 'financial', label: 'Chỉ ghi Sổ Tài chính' },
              { value: 'management', label: 'Chỉ ghi Sổ Quản trị' },
            ]}
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, height: 32 }}>
          <Switch checked={managementBookEnabled} onChange={(val: boolean) => setManagementBookEnabled(val)} />
          <span style={{ fontSize: 13 }}>Bật chế độ làm việc song song 2 hệ thống sổ</span>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          enableExport={false}
          rowKey="key"
          dataSource={customFields}
          pagination={false}
          columns={[
            { title: 'STT', dataIndex: 'index', key: 'index', width: 70 },
            { title: 'Mã trường', dataIndex: 'key', key: 'key', width: 155 },
            {
              title: 'Tên hiển thị trên chứng từ',
              key: 'label',
              render: (_: unknown, row: any) => (
                <Input
                  value={row.label}
                  onChange={(e: any) => setCustomFields((p) => p.map((it) => (it.key === row.key ? { ...it, label: e.target.value } : it)))}
                />
              ),
            },
            {
              title: 'Kiểu dữ liệu',
              dataIndex: 'type',
              key: 'type',
              width: 130,
              render: (v: string) => <Tag color={v === 'currency' ? 'blue' : 'default'}>{v === 'currency' ? 'Số tiền (VND)' : 'Văn bản'}</Tag>,
            },
            {
              title: 'Hiển thị',
              key: 'enabled',
              width: 110,
              render: (_: unknown, row: any) => (
                <Switch
                  checked={Boolean(row.enabled)}
                  onChange={(checked: boolean) => setCustomFields((p) => p.map((it) => (it.key === row.key ? { ...it, enabled: checked } : it)))}
                />
              ),
            },
          ]}
        />
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
        <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>2. Báo cáo Hợp nhất đa chi nhánh, Phân bổ chi phí và Loại trừ nội bộ</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Input type="date" value={fromDate} onChange={(e: any) => setFromDate(e.target.value)} style={{ width: 150 }} />
          <Input type="date" value={toDate} onChange={(e: any) => setToDate(e.target.value)} style={{ width: 150 }} />
          <Button icon={<ReloadOutlined />} loading={loadingReport} onClick={() => void loadAll()}>Tải báo cáo</Button>
          <Button icon={<PlusOutlined />} onClick={() => setAllocModalOpen(true)}>Phân bổ CP chi nhánh</Button>
          <Button icon={<PlusOutlined />} onClick={() => setElimModalOpen(true)}>Loại trừ nội bộ</Button>
          <ExportMenuButton
            fileName={`Bao_cao_hop_nhat_chi_nhanh_${fromDate}_${toDate}`}
            title={`Báo cáo Kết quả kinh doanh Hợp nhất đa chi nhánh (${fromDate} đến ${toDate})`}
            disabled={!report?.branches?.length}
            getMatrix={() => ({
              headers: ['Mã đơn vị', 'Tên chi nhánh / Bộ phận', 'Doanh thu (VND)', 'Chi phí (VND)', 'Lợi nhuận (VND)', 'Số bút toán GL'],
              rows: (report?.branches || []).map((b: any) => [b.branchCode, b.branchName, b.revenueVnd, b.expenseVnd, b.profitVnd, b.entryCount]),
            })}
          />
        </div>
      </div>

      {report?.summary && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Doanh thu hợp nhất (sau loại trừ)</div>
            <div style={{ fontSize: 20, color: '#009688', marginTop: 4 }}>{fmtVnd(report.summary.consolidatedRevenueVnd)}</div>
          </div>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Chi phí hợp nhất (sau loại trừ)</div>
            <div style={{ fontSize: 20, color: '#D97706', marginTop: 4 }}>{fmtVnd(report.summary.consolidatedExpenseVnd)}</div>
          </div>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Giao dịch nội bộ đã loại trừ</div>
            <div style={{ fontSize: 20, color: '#009688', marginTop: 4 }}>{fmtVnd(report.summary.totalEliminationVnd)}</div>
          </div>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Lợi nhuận hợp nhất toàn doanh nghiệp</div>
            <div style={{ fontSize: 20, color: report.summary.consolidatedProfitVnd >= 0 ? '#16A34A' : '#DC2626', marginTop: 4 }}>
              {fmtVnd(report.summary.consolidatedProfitVnd)}
            </div>
          </div>
        </div>
      )}

      <div className="transparent-table-card">
        <KTable
          enableExport={false}
          rowKey={(r: any, idx?: number) => `${r.branchName}-${idx ?? 0}`}
          loading={loadingReport}
          dataSource={report?.branches || []}
          pagination={{ pageSize: 10 }}
          columns={[
            { title: 'Mã ĐV', dataIndex: 'branchCode', key: 'branchCode', width: 100 },
            { title: 'Chi nhánh / Đơn vị', dataIndex: 'branchName', key: 'branchName' },
            { title: 'Doanh thu (VND)', dataIndex: 'revenueVnd', key: 'revenueVnd', width: 160, render: (v: number) => fmtVnd(v) },
            { title: 'Chi phí (VND)', dataIndex: 'expenseVnd', key: 'expenseVnd', width: 160, render: (v: number) => fmtVnd(v) },
            {
              title: 'Lợi nhuận (VND)',
              dataIndex: 'profitVnd',
              key: 'profitVnd',
              width: 165,
              render: (v: number) => <span style={{ color: v >= 0 ? '#16A34A' : '#DC2626' }}>{fmtVnd(v)}</span>,
            },
            { title: 'Số bút toán', dataIndex: 'entryCount', key: 'entryCount', width: 115 },
          ]}
        />
      </div>

      <Modal
        title="Phân bổ chi phí dùng chung đa chi nhánh"
        open={allocModalOpen}
        onCancel={() => !submitting && setAllocModalOpen(false)}
        footer={null}
        width={740}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày phân bổ</div>
              <Input type="date" value={allocDate} onChange={(e: any) => setAllocDate(e.target.value)} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tổng chi phí phân bổ (VND)</div>
              <Input type="number" min={0} value={allocTotal} onChange={(e: any) => setAllocTotal(Number(e.target.value) || 0)} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>TK Nguồn / TK Đích</div>
              <div style={{ display: 'flex', gap: 6 }}>
                <Input value={allocSourceAcc} placeholder="6428" onChange={(e: any) => setAllocSourceAcc(e.target.value)} />
                <Input value={allocTargetAcc} placeholder="6427" onChange={(e: any) => setAllocTargetAcc(e.target.value)} />
              </div>
            </div>
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Diễn giải phân bổ</div>
            <Input value={allocDesc} onChange={(e: any) => setAllocDesc(e.target.value)} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 13 }}>Tỷ trọng phân bổ từng chi nhánh</span>
            <Button
              icon={<PlusOutlined />}
              onClick={() =>
                setAllocBranches((p) => [...p, { id: crypto.randomUUID(), branchCode: `CN-0${p.length + 1}`, branchName: '', weight: 10 }])
              }
            >
              Thêm chi nhánh
            </Button>
          </div>
          {allocBranches.map((b) => (
            <div key={b.id} style={{ display: 'grid', gridTemplateColumns: '110px 1fr 120px 36px', gap: 8, alignItems: 'center' }}>
              <Input value={b.branchCode} placeholder="CN-01" onChange={(e: any) => setAllocBranches((p) => p.map((it) => (it.id === b.id ? { ...it, branchCode: e.target.value } : it)))} />
              <DepartmentSelect value={b.branchName} placeholder="Chọn chi nhánh hoặc đơn vị" onChange={(val) => setAllocBranches((p) => p.map((it) => (it.id === b.id ? { ...it, branchName: String(val || '') } : it)))} />
              <Input type="number" min={0} value={b.weight} onChange={(e: any) => setAllocBranches((p) => p.map((it) => (it.id === b.id ? { ...it, weight: Number(e.target.value) || 0 } : it)))} />
              <Button danger icon={<DeleteOutlined />} disabled={allocBranches.length <= 1} onClick={() => setAllocBranches((p) => p.filter((it) => it.id !== b.id))} />
            </div>
          ))}
          <Checkbox checked={allocPostGl} onChange={(e: any) => setAllocPostGl(Boolean(e.target.checked))}>
            Ghi bút toán phân bổ vào Sổ Cái
          </Checkbox>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setAllocModalOpen(false)}>Hủy</Button>
            <Button type="primary" icon={<CheckCircleOutlined />} loading={submitting} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleSubmitAllocation()}>
              Xác nhận phân bổ
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        title="Ghi nhận bút toán Loại trừ giao dịch nội bộ khi hợp nhất"
        open={elimModalOpen}
        onCancel={() => !submitting && setElimModalOpen(false)}
        footer={null}
        width={620}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày chứng từ</div>
              <Input type="date" value={elimDate} onChange={(e: any) => setElimDate(e.target.value)} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Giá trị nội bộ cần loại trừ (VND)</div>
              <Input type="number" min={0} value={elimAmount} onChange={(e: any) => setElimAmount(Number(e.target.value) || 0)} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đơn vị bán nội bộ</div>
              <Input value={elimFromBranch} onChange={(e: any) => setElimFromBranch(e.target.value)} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đơn vị mua nội bộ</div>
              <Input value={elimToBranch} onChange={(e: any) => setElimToBranch(e.target.value)} />
            </div>
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Nội dung giao dịch nội bộ</div>
            <Input value={elimReason} placeholder="Luân chuyển hàng hóa hoặc dịch vụ nội bộ giữa Trụ sở chính và Chi nhánh" onChange={(e: any) => setElimReason(e.target.value)} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setElimModalOpen(false)}>Hủy</Button>
            <Button type="primary" loading={submitting} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleSubmitElimination()}>
              Lưu bút toán loại trừ
            </Button>
          </div>
        </div>
      </Modal>
      <div style={{ marginTop: 18 }}>
        <RelatedPartyAndConsolidationDepthPanel />
      </div>
    </div>
  );
};
