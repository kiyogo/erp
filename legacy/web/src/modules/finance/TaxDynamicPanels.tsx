import { taxFormPeriod, vatPeriodForDates } from '../../../../shared/finance-periods.mjs';
import { filterTaxSourceRows, taxSourceFilterKind } from './taxWorkflowRules';
import { CoaAccountSelect } from './FinanceMasterSelects';
import { EmployeeSelect } from '../hr/EmployeeSelect';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ApiOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import {
  Alert,
  Button,
  Form,
  Input,
  Modal,
  Segmented,
  Select,
  Switch,
  Tag,
  message,
} from '../../custom-ui';
import {
  systemApi,
  taxHubApi,
  type CompanyProfile,
  type TaxHubBankTx,
  type TaxHubEvent,
  type TaxSourceReport,
  type TaxSourceRow,
  type TaxHubPolicy,
} from '../../api/endpoints';
import { downloadFile } from '../../utils/fileExporter';

const PRIMARY_BTN: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };
const money = (v: number) => `${Math.round(Number(v) || 0).toLocaleString('vi-VN')} ₫`;
const pct = (v: number) => `${Number(((Number(v) || 0) * 100).toFixed(2))}%`;
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const monthStartIso = () => `${todayIso().slice(0, 8)}01`;

function getQuickTaxPeriodRange(preset: string): { from: string; to: string } {
  const today = todayIso();
  const [yStr, mStr] = today.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const pad = (n: number) => String(n).padStart(2, '0');
  const lastDay = (yr: number, mo: number) => `${yr}-${pad(mo)}-${pad(new Date(Date.UTC(yr, mo, 0)).getUTCDate())}`;
  if (preset === 'this_month') return { from: `${y}-${pad(m)}-01`, to: lastDay(y, m) };
  if (preset === 'last_month') {
    const pm = m === 1 ? 12 : m - 1;
    const py = m === 1 ? y - 1 : y;
    return { from: `${py}-${pad(pm)}-01`, to: lastDay(py, pm) };
  }
  if (preset === 'this_quarter') {
    const qStart = Math.floor((m - 1) / 3) * 3 + 1;
    return { from: `${y}-${pad(qStart)}-01`, to: lastDay(y, qStart + 2) };
  }
  if (preset === 'last_quarter') {
    const qIdx = Math.floor((m - 1) / 3);
    const pqStart = qIdx === 0 ? 10 : (qIdx - 1) * 3 + 1;
    const py = qIdx === 0 ? y - 1 : y;
    return { from: `${py}-${pad(pqStart)}-01`, to: lastDay(py, pqStart + 2) };
  }
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}

const RECONCILE_TAG: Record<string, { color: string; label: string }> = {
  matched: { color: 'success', label: 'Khớp NH' },
  unmatched: { color: 'warning', label: 'Chờ khớp' },
  needs_manual_review: { color: 'warning', label: 'Cần rà soát tay' },
  ignored: { color: 'default', label: 'Bỏ qua đối soát' },
  amount_mismatch: { color: 'error', label: 'Lệch tiền' },
  intermediary_receivable: { color: 'blue', label: 'Trung gian thu hộ' },
  non_bank_channel: { color: 'blue', label: 'Trung gian thu hộ' },
  internal: { color: 'default', label: 'Nội bộ' },
};

const CHANNEL_TYPE_LABELS: Record<string, string> = {
  bank: 'Ngân hàng',
  intermediary: 'Trung gian thu hộ',
  internal: 'Nội bộ',
};

const BUSINESS_NATURE_OPTIONS = [
  { value: 'service_prepayment', label: 'Trả trước dịch vụ' },
  { value: 'service_sale', label: 'Bán dịch vụ trực tiếp' },
  { value: 'service_consumption', label: 'Tiêu dùng từ số dư' },
  { value: 'admin_real_payment', label: 'Admin xác nhận thu thật' },
  { value: 'promotion_bonus', label: 'Khuyến mãi, thưởng số dư' },
  { value: 'compensation', label: 'Đền bù, hoàn bù' },
  { value: 'internal_test', label: 'Thử nghiệm nội bộ' },
  { value: 'escrow_collection', label: 'Thu hộ sàn TMĐT' },
  { value: 'marketplace_settlement', label: 'Quyết toán sàn TMĐT' },
  { value: 'refund', label: 'Hoàn tiền, giảm trừ' },
  { value: 'intermediary_settlement', label: 'Trung gian chuyển về NH' },
];

const BUSINESS_NATURE_LABELS: Record<string, string> = Object.fromEntries(
  BUSINESS_NATURE_OPTIONS.map((o) => [o.value, o.label])
);

const INVOICE_TIMING_SELECT = [
  { value: 'on_payment', label: 'Khi thu tiền' },
  { value: 'on_completion', label: 'Khi hoàn thành' },
  { value: 'on_settlement', label: 'Khi quyết toán' },
  { value: 'on_delivery', label: 'Khi giao / xuất 0đ' },
  { value: 'adjustment_required', label: 'Lập HĐ điều chỉnh' },
  { value: 'not_applicable', label: 'Không lập HĐ bán' },
];

// 1. Dung trong Tai chinh -> Thue -> Loai thue (/admin/finance/tax/types)
export const TaxPolicyEditorPanel: React.FC = () => {
  const [section, setSection] = useState<'cit' | 'vat' | 'services' | 'invoice' | 'marketplace' | 'pit'>('cit');
  const [policy, setPolicy] = useState<TaxHubPolicy | null>(null);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(null);
  const [versions, setVersions] = useState<Array<{ version: number; updatedAt: string; updatedBy: string; note: string }>>([]);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const [serviceModal, setServiceModal] = useState(false);
  const [editServiceIdx, setEditServiceIdx] = useState<number | null>(null);
  const [channelModal, setChannelModal] = useState(false);
  const [editChannelIdx, setEditChannelIdx] = useState<number | null>(null);
  const [reducedModal, setReducedModal] = useState(false);

  const [serviceForm] = Form.useForm();
  const [channelForm] = Form.useForm();
  const [reducedForm] = Form.useForm();

  const load = async () => {
    try {
      const [polRes, profileRes] = await Promise.all([
        taxHubApi.getPolicy(),
        systemApi.getCompanyProfile().catch(() => ({ data: { profile: null } })),
      ]);
      setPolicy(polRes.data.policy);
      setVersions(polRes.data.versions || []);
      setCompanyProfile(profileRes.data?.profile || null);
    } catch {
      // ignore if user lacks admin role
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (!policy) return null;

  const patchPolicy = (fn: (draft: TaxHubPolicy) => TaxHubPolicy) =>
    setPolicy((prev) => (prev ? fn(structuredClone(prev)) : prev));

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const { data } = await taxHubApi.savePolicy(policy, note);
      setPolicy(data.policy);
      setNote('');
      await load();
      message.success(`Đã lưu quy tắc thuế v${data.policy.version}.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được quy tắc thuế.');
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const { data } = await taxHubApi.resetPolicy();
      setPolicy(data.policy);
      await load();
      message.success('Đã khôi phục mặc định 2025-2026.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không khôi phục được.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Segmented
          value={section}
          onChange={(v: any) => setSection(v)}
          options={[
            { value: 'cit', label: 'TNDN' },
            { value: 'vat', label: 'GTGT' },
            { value: 'services', label: 'Dịch vụ' },
            { value: 'invoice', label: 'Thời điểm HĐ' },
            { value: 'marketplace', label: 'Thương mại điện tử' },
            { value: 'pit', label: 'TNCN và Kênh' },
          ]}
        />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Tag color="cyan">Phiên bản v{policy.version}</Tag>
          {versions.length > 0 && (
            <Select
              placeholder="Bản cũ"
              style={{ width: 135 }}
              options={versions.map((v) => ({ value: v.version, label: `v${v.version} - ${String(v.updatedAt || '').slice(0, 10)}` }))}
              onChange={(ver: any) => {
                if (!ver) return;
                void taxHubApi.restorePolicyVersion(Number(ver)).then(({ data }) => {
                  setPolicy(data.policy);
                  void load();
                  message.success(`Đã khôi phục v${ver}.`);
                }).catch((err: any) => {
                  message.error(err?.response?.data?.message || 'Không khôi phục được phiên bản.');
                });
              }}
            />
          )}
          <Input value={note} onChange={(e: any) => setNote(e.target.value)} placeholder="Ghi chú" style={{ width: 140 }} />
          <Button onClick={() => void reset()} disabled={saving}>Mặc định</Button>
          <Button type="primary" icon={<SaveOutlined />} style={PRIMARY_BTN} disabled={saving} onClick={() => void save()}>Lưu</Button>
        </div>
      </div>

      {section === 'cit' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            <span>Pháp nhân từ Hồ sơ doanh nghiệp:</span>
            <Tag color="default">{companyProfile?.companyName || policy.companyTaxProfile.companyName || 'Chưa khai báo tên doanh nghiệp'}</Tag>
            <span>MST: {companyProfile?.taxCode || policy.companyTaxProfile.taxCode || 'Chưa khai báo'}</span>
            <span>Ngày ĐKKD: {companyProfile?.registrationDate || policy.companyTaxProfile.registrationDate || 'Chưa khai báo'}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12, alignItems: 'end', fontSize: 13 }}>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Doanh thu năm trước làm căn cứ bậc TNDN</div>
              <Input
                type="number"
                min={0}
                placeholder="VNĐ, để trống để tự tổng hợp hoặc áp 20%"
                value={policy.companyTaxProfile.previousYearRevenue ?? ''}
                onChange={(e: any) => patchPolicy((d) => {
                  const raw = String(e.target.value ?? '').trim();
                  d.companyTaxProfile.revenueExemptionReviewedYear = null;
                  d.companyTaxProfile.previousYearRevenue = raw === '' ? null : Number(raw);
                  return d;
                })}
              />
            </div>
            <div>
              <div
                style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}
                title="Chỉ nhập sau khi kiểm tra doanh nghiệp Việt Nam đang hoạt động, doanh thu năm trước quy đổi đủ 12 tháng không quá 1 tỷ và các trường hợp loại trừ do liên kết. Cần điền doanh thu và ngày đăng ký."
              >
                Năm xác nhận miễn TNDN theo NĐ 141/2026
              </div>
              <Input
                type="number"
                min={2026}
                placeholder="Để trống nếu chưa xác nhận"
                value={policy.companyTaxProfile.revenueExemptionReviewedYear ?? ''}
                onChange={(e: any) => patchPolicy((d) => {
                  d.companyTaxProfile.revenueExemptionReviewedYear = e.target.value ? Number(e.target.value) : null;
                  return d;
                })}
              />
            </div>
            {[2026, 2027].map(year => (
              <label key={year}>
                Xác nhận đủ điều kiện giảm 30% TNDN năm {year}
                <Input type="number" min={0} step={1} max={10000000000}
                  placeholder="Doanh thu cả năm (đồng)"
                  value={policy.companyTaxProfile.reviewedCitRevenue?.[year] ?? ''}
                  onChange={(e: any) => patchPolicy((d) => {
                    d.companyTaxProfile.reviewedCitRevenue = {
                      ...d.companyTaxProfile.reviewedCitRevenue,
                      [year]: e.target.value === '' ? null : Number(e.target.value),
                    };
                    return d;
                  })}
                />
                <span style={{ fontSize: 12 }}>Để trống nếu chưa kiểm tra điều kiện theo NĐ 398/2026. Tạm tính dùng dự kiến cả năm, quyết toán phải khớp số thực tế gồm thu nhập tài chính, thu nhập khác và đơn vị phụ thuộc.</span>
              </label>
            ))}
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Ngày ĐKKD lần đầu hưởng ưu đãi</div>
              <Input
                type="date"
                value={policy.cit.smeExemption.firstRegistrationDate || companyProfile?.registrationDate || policy.companyTaxProfile.registrationDate || ''}
                onChange={(e: any) => patchPolicy((d) => { d.cit.smeExemption.firstRegistrationDate = e.target.value; return d; })}
              />
            </div>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Số năm miễn TNDN</div>
              <Input
                type="number"
                min={0}
                max={10}
                value={policy.cit.smeExemption.exemptYears}
                onChange={(e: any) => patchPolicy((d) => { d.cit.smeExemption.exemptYears = Number(e.target.value) || 0; return d; })}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>Miễn TNDN DN nhỏ và vừa</span>
                <Switch checked={policy.cit.smeExemption.enabled} onChange={(v) => patchPolicy((d) => { d.cit.smeExemption.enabled = v; return d; })} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>Đăng ký DN nhỏ và vừa lần đầu</span>
                <Switch checked={Boolean(policy.companyTaxProfile.firstTimeSme)} onChange={(v) => patchPolicy((d) => { d.companyTaxProfile.firstTimeSme = v; return d; })} />
              </div>
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
            Bậc thuế suất TNDN (15%, 17%, 20%) xác định theo tổng doanh thu năm trước. Miễn thuế NQ 198 chỉ áp dụng khi đủ điều kiện đăng ký DN nhỏ và vừa lần đầu cùng ngày ĐKKD hợp lệ.
          </div>
          <div className="transparent-table-card">
            <KTable
              rowKey="label"
              pagination={false}
              dataSource={policy.cit.tiers}
              columns={[
                { title: 'Bậc TNDN', dataIndex: 'label', key: 'label' },
                {
                  title: 'Doanh thu tối đa',
                  key: 'max',
                  render: (_: unknown, r: any, idx: number) => (
                    <Input type="number" placeholder="VNĐ, để trống nếu không giới hạn" value={r.maxRevenue ?? ''} onChange={(e: any) => patchPolicy((d) => { d.cit.tiers[idx].maxRevenue = e.target.value === '' ? null : Number(e.target.value); return d; })} />
                  ),
                },
                {
                  title: 'Thuế suất',
                  key: 'rate',
                  width: 130,
                  render: (_: unknown, r: any, idx: number) => (
                    <Input type="number" step="0.5" placeholder="%" value={Number((r.rate * 100).toFixed(2))} onChange={(e: any) => patchPolicy((d) => { d.cit.tiers[idx].rate = (Number(e.target.value) || 0) / 100; return d; })} />
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}

      {section === 'vat' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Kỳ giảm thuế GTGT</span>
            <Button icon={<PlusOutlined />} onClick={() => { reducedForm.resetFields(); reducedForm.setFieldsValue({ reducedRate: 8, standardRate: 10 }); setReducedModal(true); }}>Thêm kỳ</Button>
          </div>
          <div className="transparent-table-card">
            <KTable
              rowKey="id"
              pagination={false}
              dataSource={policy.vat.reducedPeriods}
              columns={[
                { title: 'Từ', dataIndex: 'from', key: 'from', width: 115 },
                { title: 'Đến', dataIndex: 'to', key: 'to', width: 115 },
                { title: 'Thuế suất', dataIndex: 'reducedRate', key: 'reducedRate', width: 95, render: (v: number) => `${v}%` },
                { title: 'Căn cứ', dataIndex: 'basis', key: 'basis' },
                { title: '', key: 'del', width: 48, render: (_: unknown, _r: any, idx: number) => <Button icon={<DeleteOutlined />} style={{ width: 32, height: 32, padding: 0 }} onClick={() => patchPolicy((d) => { d.vat.reducedPeriods.splice(idx, 1); return d; })} /> },
              ]}
            />
          </div>
          <div className="transparent-table-card">
            <KTable
              rowKey="from"
              pagination={false}
              dataSource={policy.vat.nonCashThresholds}
              columns={[
                { title: 'Ngưỡng không tiền mặt từ', key: 'from', width: 170, render: (_: unknown, r: any, idx: number) => <Input type="date" value={r.from} onChange={(e: any) => patchPolicy((d) => { d.vat.nonCashThresholds[idx].from = e.target.value; return d; })} /> },
                { title: 'Số tiền ngưỡng', key: 'amount', width: 170, render: (_: unknown, r: any, idx: number) => <Input type="number" placeholder="VNĐ" value={r.amount} onChange={(e: any) => patchPolicy((d) => { d.vat.nonCashThresholds[idx].amount = Number(e.target.value) || 0; return d; })} /> },
                { title: 'Căn cứ', dataIndex: 'basis', key: 'basis' },
              ]}
            />
          </div>
        </div>
      )}

      {section === 'services' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button icon={<PlusOutlined />} onClick={() => { setEditServiceIdx(null); serviceForm.resetFields(); serviceForm.setFieldsValue({ unit: 'Gói', vatMode: 'reduced_eligible', fixedVatRate: 10, revenueAccount: '5113', deferredAccount: '3387', autoIssueEinvoice: true }); setServiceModal(true); }}>Thêm dịch vụ</Button>
          </div>
          <div className="transparent-table-card">
            <KTable
              rowKey="code"
              pagination={false}
              dataSource={policy.serviceCatalog}
              columns={[
                { title: 'Mã', dataIndex: 'code', key: 'code', width: 150 },
                { title: 'Tên dịch vụ', dataIndex: 'name', key: 'name' },
                { title: 'GTGT', key: 'vat', width: 135, render: (_: unknown, r: any) => r.vatMode === 'reduced_eligible' ? 'Giảm 8% / 10%' : r.fixedVatRate === -2 ? 'Không chịu thuế' : r.fixedVatRate === -1 ? 'Không kê khai' : `${r.fixedVatRate}%` },
                { title: 'TK DT', dataIndex: 'revenueAccount', key: 'revenueAccount', width: 80 },
                { title: 'HĐĐT', key: 'auto', width: 85, render: (_: unknown, r: any) => <Tag color={r.autoIssueEinvoice ? 'success' : 'default'}>{r.autoIssueEinvoice ? 'Tự động' : 'Tắt'}</Tag> },
                {
                  title: '',
                  key: 'act',
                  width: 82,
                  render: (_: unknown, r: any, idx: number) => (
                    <div style={{ display: 'flex', gap: 4 }}>
                      <Button icon={<EditOutlined />} style={{ width: 32, height: 32, padding: 0 }} onClick={() => { setEditServiceIdx(idx); serviceForm.setFieldsValue(r); setServiceModal(true); }} />
                      <Button icon={<DeleteOutlined />} style={{ width: 32, height: 32, padding: 0 }} onClick={() => patchPolicy((d) => { d.serviceCatalog.splice(idx, 1); return d; })} />
                    </div>
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}

      {section === 'invoice' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, alignItems: 'end' }}>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Trạng thái phê duyệt kế toán</div>
              <Select
                value={policy.invoiceTimingPolicy?.approvalStatus || 'pending_accountant'}
                onChange={(v: any) => patchPolicy((d) => {
                  if (!d.invoiceTimingPolicy) {
                    d.invoiceTimingPolicy = { approvalStatus: v, approvedBy: '', approvedAt: '', approvalNote: '', legalBasis: 'NĐ 70/2025/NĐ-CP', rules: {} };
                  } else {
                    d.invoiceTimingPolicy.approvalStatus = v;
                    if (v === 'approved' && !d.invoiceTimingPolicy.approvedAt) d.invoiceTimingPolicy.approvedAt = todayIso();
                  }
                  return d;
                })}
                options={[
                  { value: 'pending_accountant', label: 'Chờ kế toán duyệt' },
                  { value: 'approved', label: 'Đã phê duyệt' },
                ]}
              />
            </div>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Kế toán phê duyệt</div>
              <EmployeeSelect
                valueKey="id"
                value={(policy.invoiceTimingPolicy as any)?.approvedById || policy.invoiceTimingPolicy?.approvedBy || ''}
                placeholder="Chọn kế toán phê duyệt"
                onSelectEmployee={(emp) => patchPolicy((d) => {
                  if (d.invoiceTimingPolicy) {
                    (d.invoiceTimingPolicy as any).approvedById = emp ? String(emp.id || emp.key || '') : '';
                    d.invoiceTimingPolicy.approvedBy = emp ? String(emp.name || emp.fullName || '').trim() : '';
                  }
                  return d;
                })}
              />
            </div>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Ngày phê duyệt</div>
              <Input
                type="date"
                value={String(policy.invoiceTimingPolicy?.approvedAt || '').slice(0, 10)}
                onChange={(e: any) => patchPolicy((d) => {
                  if (d.invoiceTimingPolicy) d.invoiceTimingPolicy.approvedAt = e.target.value;
                  return d;
                })}
              />
            </div>
          </div>
          <div className="transparent-table-card">
            <KTable
              rowKey="value"
              pagination={false}
              dataSource={BUSINESS_NATURE_OPTIONS}
              columns={[
                { title: 'Bản chất nghiệp vụ', dataIndex: 'label', key: 'label' },
                { title: 'Mã', dataIndex: 'value', key: 'value', width: 175 },
                {
                  title: 'Thời điểm lập hóa đơn',
                  key: 'timing',
                  width: 220,
                  render: (_: unknown, r: { value: string }) => (
                    <Select
                      value={policy.invoiceTimingPolicy?.rules?.[r.value] || 'not_applicable'}
                      options={INVOICE_TIMING_SELECT}
                      onChange={(val: any) => patchPolicy((d) => {
                        if (!d.invoiceTimingPolicy) {
                          d.invoiceTimingPolicy = { approvalStatus: 'pending_accountant', approvedBy: '', approvedAt: '', approvalNote: '', legalBasis: 'NĐ 70/2025/NĐ-CP', rules: {} };
                        }
                        d.invoiceTimingPolicy.rules[r.value] = val;
                        return d;
                      })}
                    />
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}

      {section === 'marketplace' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <span>Chỉ khấu trừ cá nhân, HKD</span>
            <Switch checked={policy.marketplace.onlyWithholdForIndividualSellers} onChange={(v) => patchPolicy((d) => { d.marketplace.onlyWithholdForIndividualSellers = v; return d; })} />
          </div>
          <div className="transparent-table-card">
            <KTable
              rowKey="code"
              pagination={false}
              dataSource={policy.marketplace.categories}
              columns={[
                { title: 'Mã', dataIndex: 'code', key: 'code', width: 140 },
                { title: 'Nhóm hàng sàn TMĐT', dataIndex: 'label', key: 'label' },
                { title: 'Thuế GTGT', key: 'v', width: 120, render: (_: unknown, r: any, idx: number) => <Input type="number" step="0.1" placeholder="%" value={Number((r.vatRate * 100).toFixed(2))} onChange={(e: any) => patchPolicy((d) => { d.marketplace.categories[idx].vatRate = (Number(e.target.value) || 0) / 100; return d; })} /> },
                { title: 'Thuế TNCN', key: 'p', width: 120, render: (_: unknown, r: any, idx: number) => <Input type="number" step="0.1" placeholder="%" value={Number((r.pitRate * 100).toFixed(2))} onChange={(e: any) => patchPolicy((d) => { d.marketplace.categories[idx].pitRate = (Number(e.target.value) || 0) / 100; return d; })} /> },
              ]}
            />
          </div>
        </div>
      )}

      {section === 'pit' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10 }}>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Giảm trừ bản thân</div>
              <Input type="number" placeholder="VNĐ" value={policy.pit.sets[policy.pit.sets.length - 1]?.personalDeduction || 15500000} onChange={(e: any) => patchPolicy((d) => { if (d.pit.sets.length) d.pit.sets[d.pit.sets.length - 1].personalDeduction = Number(e.target.value) || 0; return d; })} />
            </div>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Giảm trừ người phụ thuộc</div>
              <Input type="number" placeholder="VNĐ" value={policy.pit.sets[policy.pit.sets.length - 1]?.dependentDeduction || 6200000} onChange={(e: any) => patchPolicy((d) => { if (d.pit.sets.length) d.pit.sets[d.pit.sets.length - 1].dependentDeduction = Number(e.target.value) || 0; return d; })} />
            </div>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Tỷ lệ khấu trừ vãng lai</div>
              <Input type="number" placeholder="%" value={Number((policy.pit.casualWithholdingRate * 100).toFixed(2))} onChange={(e: any) => patchPolicy((d) => { d.pit.casualWithholdingRate = (Number(e.target.value) || 0) / 100; return d; })} />
            </div>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Ngưỡng khấu trừ vãng lai</div>
              <span>2 triệu trước 01/07/2026, 5 triệu từ 01/07/2026 (tự chọn theo ngày chi trả)</span>
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Kênh và trung gian thanh toán</span>
            <Button icon={<PlusOutlined />} onClick={() => { setEditChannelIdx(null); channelForm.resetFields(); channelForm.setFieldsValue({ channelType: 'intermediary', ledgerAccount: '1388', feePercent: 0 }); setChannelModal(true); }}>Thêm kênh</Button>
          </div>
          <div className="transparent-table-card">
            <KTable
              rowKey="code"
              pagination={false}
              dataSource={policy.paymentChannels}
              columns={[
                { title: 'Mã', dataIndex: 'code', key: 'code', width: 115 },
                { title: 'Tên kênh', dataIndex: 'name', key: 'name' },
                { title: 'Loại', key: 'type', width: 145, render: (_: unknown, r: any) => <Tag color={r.channelType === 'intermediary' ? 'blue' : 'default'}>{CHANNEL_TYPE_LABELS[r.channelType || 'bank'] || 'Ngân hàng'}</Tag> },
                { title: 'TK kế toán', dataIndex: 'ledgerAccount', key: 'ledgerAccount', width: 95 },
                { title: 'Từ khóa rút về NH', key: 'kw', render: (_: unknown, r: any) => (r.settlementKeywords || []).join(', ') || '-' },
                {
                  title: '',
                  key: 'act',
                  width: 82,
                  render: (_: unknown, r: any, idx: number) => (
                    <div style={{ display: 'flex', gap: 4 }}>
                      <Button icon={<EditOutlined />} style={{ width: 32, height: 32, padding: 0 }} onClick={() => { setEditChannelIdx(idx); channelForm.setFieldsValue({ ...r, memoPrefixesText: (r.memoPrefixes || []).join(', '), settlementKeywordsText: (r.settlementKeywords || []).join(', ') }); setChannelModal(true); }} />
                      <Button icon={<DeleteOutlined />} style={{ width: 32, height: 32, padding: 0 }} onClick={() => patchPolicy((d) => { d.paymentChannels.splice(idx, 1); return d; })} />
                    </div>
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}

      <Modal title="Danh mục dịch vụ" open={serviceModal} onCancel={() => setServiceModal(false)} footer={null} width={520}>
        <Form form={serviceForm} layout="vertical" style={{ marginTop: 14 }} onFinish={(v: any) => {
          patchPolicy((d) => {
            const item = {
              code: String(v.code || '').trim().toUpperCase(),
              name: String(v.name || '').trim(),
              unit: String(v.unit || 'Gói').trim(),
              vatMode: v.vatMode || 'reduced_eligible',
              fixedVatRate: Number(v.fixedVatRate ?? 10),
              revenueAccount: String(v.revenueAccount || '5113').trim(),
              deferredAccount: '3387',
              autoIssueEinvoice: v.autoIssueEinvoice !== false,
              marketplaceCategory: null,
              isPassthrough: false,
              active: true,
            };
            if (editServiceIdx !== null) d.serviceCatalog[editServiceIdx] = item;
            else d.serviceCatalog.push(item);
            return d;
          });
          setServiceModal(false);
        }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="code" label="Mã dịch vụ" rules={[{ required: true }]}><Input placeholder="HOSTING_SERVER" /></Form.Item>
            <Form.Item name="name" label="Tên dịch vụ" rules={[{ required: true }]}><Input placeholder="Dịch vụ máy chủ" /></Form.Item>
            <Form.Item name="vatMode" label="Chế độ GTGT"><Select options={[{ value: 'reduced_eligible', label: 'Giảm 8% / 10%' }, { value: 'fixed', label: 'Cố định' }]} /></Form.Item>
            <Form.Item name="fixedVatRate" label="Mức thuế"><Select options={[{ value: 10, label: '10%' }, { value: 8, label: '8%' }, { value: 5, label: '5%' }, { value: 0, label: '0%' }, { value: -2, label: 'Không chịu thuế' }, { value: -1, label: 'Không kê khai' }]} /></Form.Item>
            <Form.Item name="revenueAccount" label="TK doanh thu"><CoaAccountSelect /></Form.Item>
            <Form.Item name="unit" label="Đơn vị"><Input placeholder="Gói" /></Form.Item>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setServiceModal(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN}>Xác nhận</Button>
          </div>
        </Form>
      </Modal>

      <Modal title="Kênh thanh toán" open={channelModal} onCancel={() => setChannelModal(false)} footer={null} width={520}>
        <Form form={channelForm} layout="vertical" style={{ marginTop: 14 }} onFinish={(v: any) => {
          patchPolicy((d) => {
            const existing = editChannelIdx !== null ? d.paymentChannels[editChannelIdx] : null;
            const item = {
              code: String(v.code || '').trim().toLowerCase(),
              name: String(v.name || '').trim(),
              provider: existing?.provider || 'other',
              channelType: v.channelType || 'intermediary',
              ledgerAccount: String(v.ledgerAccount || (v.channelType === 'intermediary' ? '1388' : '1121')).trim(),
              feePercent: Number(v.feePercent || 0),
              memoPrefixes: String(v.memoPrefixesText || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
              settlementKeywords: String(v.settlementKeywordsText || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
              isNonCash: true,
              active: true,
            };
            if (editChannelIdx !== null) d.paymentChannels[editChannelIdx] = item;
            else d.paymentChannels.push(item);
            return d;
          });
          setChannelModal(false);
        }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="code" label="Mã kênh" rules={[{ required: true }]}><Input placeholder="vnpay, momo, bank_transfer" /></Form.Item>
            <Form.Item name="name" label="Tên kênh" rules={[{ required: true }]}><Input placeholder="Cổng thanh toán / Ví điện tử" /></Form.Item>
            <Form.Item name="channelType" label="Loại kênh">
              <Select options={[{ value: 'bank', label: 'Ngân hàng' }, { value: 'intermediary', label: 'Cổng thanh toán / Thu hộ' }, { value: 'internal', label: 'Nội bộ' }]} />
            </Form.Item>
            <Form.Item name="ledgerAccount" label="Tài khoản"><CoaAccountSelect /></Form.Item>
            <Form.Item name="feePercent" label="Tỷ lệ phí dịch vụ"><Input type="number" step="0.1" placeholder="%" /></Form.Item>
            <Form.Item name="memoPrefixesText" label="Tiền tố mã GD"><Input placeholder="DH, ORD, INV" /></Form.Item>
          </div>
          <Form.Item name="settlementKeywordsText" label="Từ khóa nhận diện đối soát ngân hàng"><Input placeholder="VNPAY, MOMO, SHOPEE" /></Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setChannelModal(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN}>Xác nhận</Button>
          </div>
        </Form>
      </Modal>

      <Modal title="Thêm kỳ giảm GTGT" open={reducedModal} onCancel={() => setReducedModal(false)} footer={null} width={460}>
        <Form form={reducedForm} layout="vertical" style={{ marginTop: 14 }} onFinish={(v: any) => {
          patchPolicy((d) => {
            d.vat.reducedPeriods.unshift({ id: `period-${crypto.randomUUID()}`, from: v.from, to: v.to, reducedRate: Number(v.reducedRate || 8), standardRate: 10, basis: v.basis || '' });
            return d;
          });
          setReducedModal(false);
        }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="from" label="Từ ngày" rules={[{ required: true }]}><Input type="date" /></Form.Item>
            <Form.Item name="to" label="Đến ngày" rules={[{ required: true }]}><Input type="date" /></Form.Item>
            <Form.Item name="reducedRate" label="Thuế suất giảm"><Input type="number" placeholder="%" /></Form.Item>
            <Form.Item name="basis" label="Căn cứ"><Input placeholder="Nghị quyết, Nghị định" /></Form.Item>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setReducedModal(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN}>Thêm</Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};

function SourceReconciliation({ report }: { report: TaxSourceReport }) {
  const [source, setSource] = useState('all');
  const names = new Map(report.sources.map(item => [item.source, item.name]));
  const [kind, setKind] = useState('all');
  const sources = report.sources.filter(item => source === 'all' || source === item.source);
  const rows = sources.flatMap(item => item.rows);
  const kinds = new Map(rows.map(row => [taxSourceFilterKind(row.kind), row.label]));
  const hasMonthly = filterTaxSourceRows(rows, 'monthly').length > 0;
  const singleKind = kinds.size === 1 ? Array.from(kinds.keys())[0] : null;
  const selected = singleKind || (kinds.has(kind) || (kind === 'monthly' && hasMonthly) ? kind : 'all');
  const visible = filterTaxSourceRows(rows, selected);
  const showSettlement = visible.some(row => row.gross !== undefined);
  const formatTime = (v: string) => new Date(v).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  const hasUnavailableSource = sources.some(item => item.status !== 'ok');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 16 }}>Đối chiếu theo nguồn</span>
        <Select
          aria-label="Nguồn đối chiếu"
          value={source}
          style={{ width: 170, maxWidth: '100%' }}
          options={[{ value: 'all', label: 'Tất cả nguồn' }, ...report.sources.map(item => ({ value: item.source, label: item.name }))]}
          onChange={(value: string) => { setSource(value); setKind('all'); }}
        />
        {kinds.size > 1 && <Select
          aria-label="Loại phát sinh"
          value={selected}
          style={{ width: 288, maxWidth: '100%' }}
          options={[
            { value: 'all', label: 'Tất cả loại phát sinh' },
            ...(hasMonthly ? [{ value: 'monthly', label: 'Thuê tháng sau hoàn tiền' }] : []),
            ...Array.from(kinds, ([value, label]) => ({ value, label })),
          ]}
          onChange={setKind}
        />}
        {selected !== 'all' && visible.length > 0 && !hasUnavailableSource && (
          <span>Tổng đã lọc {money(visible.reduce((sum, row) => sum + row.amount, 0))}</span>
        )}
      </div>
      <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
        Chỉ đối chiếu. Các khoản này không tự cộng vào tờ khai hay Sổ Cái.
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 12 }}>
        {sources.map(item => (
          <span key={item.source} style={{ color: item.status === 'ok' ? 'var(--text-muted, #64748B)' : '#B45309' }}>
            {item.name} {item.status === 'missing' ? 'chưa đồng bộ' : item.status === 'invalid' ? 'cần kiểm tra dữ liệu nguồn'
              : item.status === 'stale' ? 'chậm cập nhật từ' : item.source === 'mam' ? 'đọc sao kê lúc' : 'cập nhật lúc'} {item.asOf && formatTime(item.asOf)}
          </span>
        ))}
      </div>
      {visible.length ? (
        <div className="transparent-table-card">
          <KTable<TaxSourceRow>
            key={source + '-' + selected}
            viewKeyPrefix="tax-source-reconciliation"
            rowKey={row => row.source + '-' + row.kind}
            dataSource={visible}
            pagination={visible.length > 8 ? { pageSize: 8 } : false}
            scroll={{ x: showSettlement ? 880 : 580 }}
            columns={[
              { title: 'Nguồn', key: 'source', dataIndex: 'source', width: 110, render: (v: string) => names.get(v) || v },
              { title: 'Loại phát sinh', key: 'label', dataIndex: 'label', width: 275 },
              { title: 'Số dòng', key: 'count', dataIndex: 'count', width: 95, align: 'right', render: (v: number) => v.toLocaleString('vi-VN') },
              { title: 'Số tiền', key: 'amount', dataIndex: 'amount', width: 145, align: 'right', render: money },
              ...(showSettlement ? [
                { title: 'Tổng đơn', key: 'gross', dataIndex: 'gross', width: 145, align: 'right' as const, render: (v?: number) => v == null ? '-' : money(v) },
                { title: 'Người bán nhận', key: 'seller', dataIndex: 'seller', width: 150, align: 'right' as const, render: (v?: number) => v == null ? '-' : money(v) },
              ] : []),
            ]}
          />
        </div>
      ) : (
        <span>{hasUnavailableSource ? 'Chưa đủ dữ liệu đối chiếu. Kiểm tra nguồn và bấm Lọc để tải lại.' : 'Không có phát sinh trong kỳ. Chọn khoảng ngày khác và bấm Lọc.'}</span>
      )}
    </div>
  );
}

// 2. Dung trong Tai chinh -> Thue -> Khai thue (/admin/finance/tax/declaration)
export const TaxEcosystemDeclarationPanel: React.FC = () => {
  const [fromDate, setFromDate] = useState(monthStartIso());
  const [toDate, setToDate] = useState(todayIso());
  const [appFilter, setAppFilter] = useState<string>('all');
  const [appOptions, setAppOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [htkkForm, setHtkkForm] = useState<'01_GTGT' | '03_TNDN' | '01_CNKD_TMDT' | '01_NTNN' | '05_KK_TNCN' | '05_QTT_TNCN'>('01_GTGT');
  const [citModalOpen, setCitModalOpen] = useState(false);
  const [citYear, setCitYear] = useState<string>(() => todayIso().slice(0, 4));
  const [citData, setCitData] = useState<any>(null);
  const [citLoading, setCitLoading] = useState(false);
  const [citSaving, setCitSaving] = useState(false);
  const [citNonDeduct, setCitNonDeduct] = useState<Array<{ id?: string; description: string; amount: number; basis: string }>>([]);
  const [citLosses, setCitLosses] = useState<Array<{ year: string; lossAmount: number; usedPrior: number }>>([]);
  const [citProvisionalPaid, setCitProvisionalPaid] = useState<number>(0);
  const [citExemptIncome, setCitExemptIncome] = useState(0);
  const [citDecreaseAdj, setCitDecreaseAdj] = useState<number>(0);
  const [summary, setSummary] = useState<any>(null);
  const [sourceReport, setSourceReport] = useState<TaxSourceReport | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loadingReport, setLoadingReport] = useState(true);
  const [loadedApp, setLoadedApp] = useState('');
  const [savingReturn, setSavingReturn] = useState(false);
  const [sourceError, setSourceError] = useState(false);
  const loadId = React.useRef(0);
  const [events, setEvents] = useState<TaxHubEvent[]>([]);
  const [showEvents, setShowEvents] = useState(false);
  const [policy, setPolicy] = useState<TaxHubPolicy | null>(null);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [quoteRes, setQuoteRes] = useState<any>(null);
  const [ledgerModal, setLedgerModal] = useState(false);
  const [ledgerPreview, setLedgerPreview] = useState<any>(null);
  const [syncingLedger, setSyncingLedger] = useState(false);
  const [reclassTarget, setReclassTarget] = useState<TaxHubEvent | null>(null);
  const [reclassPreview, setReclassPreview] = useState<any>(null);
  const [vatReconcileOpen, setVatReconcileOpen] = useState(false);
  const [vatReconcileData, setVatReconcileData] = useState<any>(null);
  const [vatReconcileLoading, setVatReconcileLoading] = useState(false);
  const [vatClosingOpen, setVatClosingOpen] = useState(false);
  const [vatClosingData, setVatClosingData] = useState<any>(null);
  const [vatClosingLoading, setVatClosingLoading] = useState(false);
  const [vatClosingPosting, setVatClosingPosting] = useState(false);
  const [vatClosingDate, setVatClosingDate] = useState(todayIso());
  const [returnLocks, setReturnLocks] = useState<any[] | null>(null);
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const [unlockReason, setUnlockReason] = useState('');
  const [htkkCheckResult, setHtkkCheckResult] = useState<any>(null);
  const [htkkCheckOpen, setHtkkCheckOpen] = useState(false);
  const [quoteForm] = Form.useForm();
  const [reclassForm] = Form.useForm();

  const load = async (from = fromDate, to = toDate, targetApp = appFilter) => {
    if (!from || !to || from > to) {
      message.error('Chọn đủ hai ngày và bảo đảm ngày bắt đầu không sau ngày kết thúc.');
      return;
    }
    const id = ++loadId.current;
    setLoadingReport(true);
    setLoadError(false);
    setReturnLocks(null);
    setSourceReport(null);
    setSourceError(false);
    try {
      const scopedApp = targetApp && targetApp !== 'all' ? targetApp : undefined;
      const [sumRes, evRes, polRes, appsRes, locksRes, sourcesRes] = await Promise.all([
        taxHubApi.getSummary({ from, to, appCode: scopedApp }),
        taxHubApi.listEvents({ from, to, appCode: scopedApp, limit: 150 }),
        taxHubApi.getPolicy(),
        taxHubApi.listApps().catch(() => ({ data: { data: [] } })),
        taxHubApi.listTaxReturnLocks().catch(() => null),
        scopedApp ? null : taxHubApi.getSourceReport({ from, to }).catch(() => null),
      ]);
      if (id !== loadId.current) return;
      setSourceError(!scopedApp && !sourcesRes);
      setSourceReport(sourcesRes?.data || null);
      if (sumRes.data?.period?.from !== from || sumRes.data?.period?.to !== to || !sumRes.data?.totals) {
        throw new Error('Báo cáo trả về không đúng kỳ.');
      }
      setLoadedApp(targetApp);
      setSummary(sumRes.data);
      const evList = evRes.data.data || [];
      setEvents(evList);
      setPolicy(polRes.data.policy || null);
      setReturnLocks(Array.isArray(locksRes?.data?.locks) ? locksRes.data.locks : null);
      const registeredApps = Array.isArray(appsRes.data?.data) ? appsRes.data.data : [];
      const seenCodes = new Map<string, string>();
      for (const a of registeredApps) {
        if (a?.appCode) seenCodes.set(String(a.appCode), a.name ? `${a.appCode} - ${a.name}` : String(a.appCode));
      }
      for (const row of Array.isArray(sumRes.data?.byApp) ? sumRes.data.byApp : []) {
        if (row?.appCode && !seenCodes.has(String(row.appCode))) seenCodes.set(String(row.appCode), String(row.appCode));
      }
      for (const ev of evList) {
        if (ev?.appCode && !seenCodes.has(String(ev.appCode))) seenCodes.set(String(ev.appCode), String(ev.appCode));
      }
      setAppOptions(Array.from(seenCodes.entries()).map(([value, label]) => ({ value, label })));
    } catch {
      if (id === loadId.current) setLoadError(true);
    } finally {
      if (id === loadId.current) setLoadingReport(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  function showCitReport(data: any) {
    setCitData(data);
    setCitNonDeduct(data.nonDeductibleItems);
    setCitLosses(data.lossCarryforwards);
    setCitProvisionalPaid(data.summary?.E1_provisionalTaxPaid ?? data.provisionalTaxPaid ?? 0);
    setCitExemptIncome(data.summary?.C2_exemptIncome ?? data.exemptIncome ?? 0);
    setCitDecreaseAdj(data.summary?.B8_totalDecreaseAdjustments ?? data.totalDecreaseAdjustments ?? 0);
  }

  useEffect(() => {
    if (!citModalOpen) return;
    let current = true;
    setCitData(null);
    setCitLoading(true);
    void taxHubApi.getCitFinalization(citYear).then(({ data }) => {
      if (current && data?.year === citYear) showCitReport(data);
    }).catch((err: any) => {
      if (current) message.error(err?.response?.data?.message || 'Không tải được số liệu quyết toán 03/TNDN.');
    }).finally(() => {
      if (current) setCitLoading(false);
    });
    return () => { current = false; };
  }, [citModalOpen, citYear]);

  const citReady = !citLoading && citData?.year === citYear;
  const citReadOnly = citSaving || Boolean(citData?.locked);
  const citDirty = citReady && (
    citNonDeduct !== citData.nonDeductibleItems || citLosses !== citData.lossCarryforwards ||
    citProvisionalPaid !== (citData.summary?.E1_provisionalTaxPaid ?? citData.provisionalTaxPaid ?? 0) ||
    citExemptIncome !== (citData.summary?.C2_exemptIncome ?? citData.exemptIncome ?? 0) ||
    citDecreaseAdj !== (citData.summary?.B8_totalDecreaseAdjustments ?? citData.totalDecreaseAdjustments ?? 0)
  );
  const nextLossYear = Array.from({ length: 5 }, (_, i) => String(Number(citYear) - i - 1))
    .find(year => !citLosses.some(row => row.year === year));

  function leaveCitReport(next: () => void) {
    if (citSaving) return;
    if (!citDirty) return next();
    Modal.confirm({
      title: 'Bỏ điều chỉnh chưa lưu?',
      content: `Các thay đổi của năm ${citYear} sẽ bị bỏ nếu tiếp tục.`,
      okText: 'Bỏ thay đổi', cancelText: 'Tiếp tục sửa', onOk: next,
    });
  }

  const serviceOptions = useMemo(
    () => (policy?.serviceCatalog || []).map((s) => ({ value: s.code, label: `${s.code} - ${s.name}` })),
    [policy]
  );

  const reportReady = !loadingReport && !loadError && loadedApp === appFilter &&
    summary?.period?.from === fromDate && summary?.period?.to === toDate;
  const activeAppParam = appFilter !== 'all' ? appFilter : undefined;
  const currentPeriodKey = taxFormPeriod(htkkForm, fromDate, toDate);
  const fullPeriod = vatPeriodForDates(fromDate, toDate);
  const activeReturnLock = returnLocks?.find(l => l.formCode === htkkForm && l.period === currentPeriodKey && l.locked);
  const canManageReturn = reportReady && Boolean(currentPeriodKey && returnLocks) && !activeAppParam && !savingReturn;
  const filterBusy = savingReturn || syncingLedger;
  const annualForm = htkkForm === '03_TNDN' || htkkForm === '05_QTT_TNCN';

  const openVatThreeWayReconcile = async () => {
    if (activeAppParam) {
      message.warning('Chọn tất cả ứng dụng để đối chiếu với Sổ Cái toàn doanh nghiệp.');
      return;
    }
    setVatReconcileData(null);
    setVatReconcileOpen(true);
    setVatReconcileLoading(true);
    try {
      const { data } = await taxHubApi.getVatThreeWayReconcile({ from: fromDate, to: toDate, appCode: activeAppParam });
      setVatReconcileData(data);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được dữ liệu đối chiếu 3 chiều GTGT.');
    } finally {
      setVatReconcileLoading(false);
    }
  };

  const openVatClosingModal = async () => {
    setVatClosingData(null);
    setVatClosingOpen(true);
    setVatClosingLoading(true);
    setVatClosingDate(toDate || todayIso());
    try {
      const { data } = await taxHubApi.getVatClosingPreview({ from: fromDate, to: toDate, appCode: activeAppParam });
      setVatClosingData(data);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tính được bút toán kết chuyển GTGT.');
    } finally {
      setVatClosingLoading(false);
    }
  };

  const postVatClosing = async () => {
    setVatClosingPosting(true);
    try {
      const { data } = await taxHubApi.postVatClosingEntry({
        from: fromDate,
        to: toDate,
        period: vatClosingData.period,
        entryDate: vatClosingDate,
        appCode: activeAppParam,
      });
      message.success(`Đã ghi bút toán kết chuyển GTGT ${data?.entry?.voucherCode || ''} vào Sổ Cái.`);
      setVatClosingOpen(false);
      await load(fromDate, toDate, appFilter);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không ghi được bút toán kết chuyển GTGT.');
    } finally {
      setVatClosingPosting(false);
    }
  };

  const handleLockCurrentReturn = async () => {
    if (!canManageReturn || activeReturnLock) return;
    setSavingReturn(true);
    try {
      await taxHubApi.lockTaxReturn({
        formCode: htkkForm,
        period: currentPeriodKey,
        from: fromDate,
        to: toDate,
      });
      message.success(`Đã chốt tờ khai ${htkkForm} kỳ ${currentPeriodKey}.`);
      await load(fromDate, toDate, appFilter);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không chốt được tờ khai.');
      if (err?.response?.status === 409) await load();
    } finally {
      setSavingReturn(false);
    }
  };

  const handleUnlockCurrentReturn = async () => {
    if (!canManageReturn || !activeReturnLock) return;
    if (!unlockReason.trim()) {
      message.error('Vui lòng nhập lý do mở khóa tờ khai.');
      return;
    }
    setSavingReturn(true);
    try {
      await taxHubApi.unlockTaxReturn({
        formCode: htkkForm,
        period: currentPeriodKey,
        reason: unlockReason.trim(),
      });
      message.success(`Đã mở khóa tờ khai ${htkkForm} kỳ ${currentPeriodKey}.`);
      setUnlockModalOpen(false);
      setUnlockReason('');
      await load(fromDate, toDate, appFilter);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không mở khóa được tờ khai.');
      if (err?.response?.status === 409) await load();
    } finally {
      setSavingReturn(false);
    }
  };

  const exportXml = async (annualReport?: { year: string; reportVersion: string }) => {
    if (!annualReport && (!reportReady || !currentPeriodKey || !returnLocks)) return;
    const form = annualReport ? '03_TNDN' : htkkForm;
    const period = annualReport?.year ?? currentPeriodKey;
    if (!annualReport && (!fromDate || !toDate || fromDate > toDate ||
      (form === '03_TNDN' && fromDate.slice(0, 4) !== toDate.slice(0, 4)))) {
      message.error('Chọn khoảng ngày hợp lệ trong kỳ kê khai trước khi xuất XML.');
      return;
    }
    const annual = form === '03_TNDN' || form === '05_QTT_TNCN';
    const from = annual ? `${period}-01-01` : fromDate;
    const to = annual ? `${period}-12-31` : toDate;
    const appCode = annual ? undefined : activeAppParam;
    const params = { from, to, period, appCode };
    try {
      const { data: check } = await taxHubApi.validateHtkkBeforeExport(form, params);
      if (!check?.canExport) {
        setHtkkCheckResult(check);
        setHtkkCheckOpen(true);
        return;
      }
      const { data } = await taxHubApi.exportHtkkXml(form, { ...params, reportVersion: annualReport?.reportVersion });
      const suffix = form === '03_TNDN' ? period : `${appCode ? `${appCode}_` : ''}${from}_${to}`;
      downloadFile(`HTKK_${form}_${suffix}.xml`, new Blob([data], { type: 'application/xml;charset=utf-8' }));
      setHtkkCheckResult({ ...check, downloaded: true });
      setHtkkCheckOpen(true);
      message.success(`Đã xuất ${form}.xml cho kỳ ${from} đến ${to}.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không xuất được XML. Vui lòng tải lại và kiểm tra số liệu.');
    }
  };

  const runQuote = async (v: any) => {
    try {
      const { data } = await taxHubApi.quote({ serviceCode: v.serviceCode, grossAmount: Number(v.grossAmount || 0), date: v.date || todayIso(), paymentChannel: v.paymentChannel });
      setQuoteRes(data.quote);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tính được thuế.');
    }
  };

  const openLedgerSync = async () => {
    setSyncingLedger(true);
    try {
      const { data } = await taxHubApi.syncLedger({ from: fromDate, to: toDate, appCode: activeAppParam, dryRun: true });
      setLedgerPreview(data);
      setLedgerModal(true);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không xem trước được bút toán sổ cái.');
    } finally {
      setSyncingLedger(false);
    }
  };

  const confirmLedgerSync = async () => {
    setSyncingLedger(true);
    try {
      const { data } = await taxHubApi.syncLedger({ from: fromDate, to: toDate, appCode: activeAppParam, dryRun: false });
      message.success(`Đã ghi ${data.createdCount} mới và cập nhật ${data.updatedCount} bút toán sổ cái.`);
      setLedgerModal(false);
      await load(fromDate, toDate, appFilter);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Đồng bộ sổ cái thất bại.');
    } finally {
      setSyncingLedger(false);
    }
  };

  const runReclassify = async (dryRun: boolean) => {
    if (!reclassTarget) return;
    try {
      const values = reclassForm.getFieldsValue();
      const { data } = await taxHubApi.reclassifyEventNature(reclassTarget.id, {
        businessNature: values.businessNature,
        grossAmount: Number(values.grossAmount ?? reclassTarget.grossAmount),
        gatewayFee: Number(values.gatewayFee ?? reclassTarget.gatewayFee),
        note: values.note || '',
        dryRun,
      });
      if (dryRun) {
        setReclassPreview(data);
      } else {
        message.success('Đã cập nhật phân loại nghiệp vụ.');
        setReclassTarget(null);
        setReclassPreview(null);
        await load(fromDate, toDate, appFilter);
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Phân loại lại thất bại.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <Select
            disabled={filterBusy}
            aria-label="Chọn kỳ kê khai nhanh"
            placeholder="Chọn kỳ nhanh"
            style={{ width: 145 }}
            onChange={(preset: string) => {
              if (!preset) return;
              const range = getQuickTaxPeriodRange(preset);
              setFromDate(range.from);
              setToDate(range.to);
              void load(range.from, range.to, appFilter);
            }}
            options={[
              { value: 'this_quarter', label: 'Quý hiện tại' },
              { value: 'last_quarter', label: 'Quý trước' },
              { value: 'this_month', label: 'Tháng hiện tại' },
              { value: 'last_month', label: 'Tháng trước' },
              { value: 'this_year', label: 'Cả năm nay' },
            ]}
          />
          <Input aria-label="Từ ngày" disabled={filterBusy} type="date" value={fromDate} onChange={(e: any) => setFromDate(e.target.value)} style={{ width: 145 }} />
          <Input aria-label="Đến ngày" disabled={filterBusy} type="date" value={toDate} onChange={(e: any) => setToDate(e.target.value)} style={{ width: 145 }} />
          <Select
            disabled={filterBusy}
            aria-label="Lọc theo ứng dụng"
            value={appFilter}
            style={{ width: 175 }}
            onChange={(v: string) => { setAppFilter(v); void load(fromDate, toDate, v); }}
            options={[{ value: 'all', label: 'Tất cả ứng dụng' }, ...appOptions]}
          />
          <Button icon={<ReloadOutlined />} disabled={filterBusy || loadingReport} onClick={() => void load(fromDate, toDate, appFilter)}>{loadError ? 'Thử lại' : 'Lọc'}</Button>
          <Button icon={<ApiOutlined />} disabled={!policy} onClick={() => {
            quoteForm.resetFields();
            quoteForm.setFieldsValue({ serviceCode: serviceOptions.length === 1 ? serviceOptions[0].value : undefined, date: todayIso() });
            setQuoteRes(null);
            setQuoteOpen(true);
          }}>Tính thử</Button>
          <Button icon={<SyncOutlined />} disabled={!reportReady || filterBusy} onClick={() => void openLedgerSync()}>Đồng bộ sổ cái</Button>
          <Button disabled={!reportReady || filterBusy || !!activeAppParam} onClick={() => void openVatThreeWayReconcile()}>Đối chiếu 3 chiều GTGT</Button>
          <Button disabled={!reportReady || !fullPeriod || !!activeAppParam || filterBusy} onClick={() => void openVatClosingModal()}>Kết chuyển GTGT cuối kỳ</Button>
          <Button disabled={!reportReady || filterBusy} onClick={() => {
            setCitYear(fromDate.slice(0, 4));
            setCitData(null);
            setCitLoading(true);
            setCitModalOpen(true);
          }}>
            Quyết toán 03/TNDN
          </Button>
          <Button disabled={!reportReady} onClick={() => setShowEvents((v) => !v)}>{showEvents ? 'Ẩn giao dịch' : 'Giao dịch'}</Button>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <Select
            disabled={filterBusy}
            aria-label="Mẫu tờ khai"
            value={htkkForm}
            style={{ width: 170 }}
            onChange={(v: any) => setHtkkForm(v)}
            options={[
              { value: '01_GTGT', label: '01/GTGT' },
              { value: '03_TNDN', label: '03/TNDN (Năm)' },
              { value: '05_KK_TNCN', label: '05/KK-TNCN' },
              { value: '05_QTT_TNCN', label: '05/QTT-TNCN (Năm)' },
              { value: '01_NTNN', label: '01/NTNN' },
              { value: '01_CNKD_TMDT', label: '01/CNKD-TMĐT' },
            ]}
          />
          {activeReturnLock ? (
            <Button disabled={!canManageReturn} onClick={() => { setUnlockReason(''); setUnlockModalOpen(true); }}>Đã chốt kỳ {currentPeriodKey} - Mở khóa</Button>
          ) : (
            <Button disabled={!canManageReturn} onClick={() => void handleLockCurrentReturn()}>Chốt tờ khai</Button>
          )}
          <Button type="primary" icon={<DownloadOutlined />} style={PRIMARY_BTN} disabled={!reportReady || !currentPeriodKey || !returnLocks || filterBusy || (!!activeAppParam && annualForm)} onClick={() => void exportXml()}>Xuất HTKK</Button>
        </div>
      </div>

      {!reportReady ? (
        <span role="status">{loadingReport ? 'Đang tải báo cáo...' : loadError ? 'Không tải được báo cáo. Bấm Thử lại.' : 'Ngày đã đổi. Bấm Lọc để cập nhật.'}</span>
      ) : <>
      <div role="status" style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
        {!returnLocks ? 'Chưa kiểm tra được trạng thái chốt. Bấm Lọc để thử lại.'
          : !currentPeriodKey ? (annualForm ? 'Chọn ngày trong cùng năm quyết toán.' : 'Để chốt hoặc xuất, chọn trọn tháng hoặc quý ở Chọn kỳ nhanh.')
          : activeAppParam ? 'Đang lọc một ứng dụng. Chọn tất cả ứng dụng để chốt tờ khai.'
          : `Kỳ ${currentPeriodKey}. Kiểm tra XML trên HTKK chính thức trước khi nộp.`}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 10 }}>
        <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: '10px 12px', background: 'var(--bg-surface, #FFFFFF)' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Doanh thu tính thuế</div>
          <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)', marginTop: 2 }}>{money(summary.totals?.taxableRevenue || 0)}</div>
        </div>
        <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: '10px 12px', background: 'var(--bg-surface, #FFFFFF)' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>GTGT đầu ra</div>
          <div style={{ fontSize: 16, color: '#009688', marginTop: 2 }}>{money(summary.totals?.outputVat || 0)}</div>
        </div>
        <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: '10px 12px', background: 'var(--bg-surface, #FFFFFF)' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>GTGT đầu vào đủ ĐK khấu trừ</div>
          <div style={{ fontSize: 16, color: '#16A34A', marginTop: 2 }}>{money(summary.totals?.eligibleDeductibleInputVat ?? summary.totals?.deductibleInputVat ?? 0)}</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
            Tạm tính: {money(summary.totals?.estimatedInputVat ?? summary.totals?.deductibleInputVat ?? 0)} - Kê khai: {money(summary.totals?.declaredInputVat ?? summary.totals?.deductibleInputVat ?? 0)}
          </div>
        </div>
        <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: '10px 12px', background: 'var(--bg-surface, #FFFFFF)' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>GTGT đầu vào không đủ ĐK</div>
          <div style={{ fontSize: 16, color: (summary.totals?.ineligibleInputVat || 0) > 0 ? '#DC2626' : '#0F172A', marginTop: 2 }}>
            {money(summary.totals?.ineligibleInputVat || 0)}
          </div>
          {(summary.totals?.pendingProofInputVat || 0) > 0 && (
            <div style={{ fontSize: 11, color: '#D97706', marginTop: 2 }}>
              Trả chậm chờ UNC: {money(summary.totals?.pendingProofInputVat || 0)}
            </div>
          )}
        </div>
        <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: '10px 12px', background: 'var(--bg-surface, #FFFFFF)' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Phí thanh toán và Thu hộ</div>
          <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)', marginTop: 2 }}>
            {money(summary.totals?.gatewayFees || 0)} - {money(summary.totals?.passthroughAmount || 0)}
          </div>
        </div>
        <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: '10px 12px', background: 'var(--bg-surface, #FFFFFF)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Thuế TNDN</span>
            <Tag color={summary.citProjection?.calculationMode === 'gl_backed' ? 'success' : 'warning'}>
              {summary.citProjection?.calculationMode === 'gl_backed' ? 'Theo Sổ cái' : 'Ước tính'}
            </Tag>
          </div>
          <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)', marginTop: 2 }}>
            {`${money(summary.citProjection?.payableCit || 0)} - ${pct(summary.citProjection?.baseRate || 0.2)}`}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
            LNTT: {money(summary.citProjection?.preTaxAccountingProfit ?? summary.citProjection?.profitBeforeTax ?? 0)}
            {summary.citProjection?.basis ? ` - ${summary.citProjection.basis}` : ''}
          </div>
        </div>
      </div>

      {appFilter === 'all' && (
        sourceReport && sourceReport.from === fromDate && sourceReport.to === toDate
          ? <SourceReconciliation report={sourceReport} />
          : sourceError ? <Alert type="warning" message="Không tải được đối chiếu theo nguồn. Bấm Lọc để thử lại." />
          : <span>Chọn đủ khoảng ngày và bấm Lọc để tải đối chiếu theo nguồn.</span>
      )}

      {Array.isArray(summary.inputVatAnalysis?.reasonSummary) && summary.inputVatAnalysis.reasonSummary.length > 0 && (
        <Alert
          type="warning"
          showIcon
          message={`Có ${summary.inputVatAnalysis.ineligibleDocumentCount || 0} chứng từ đầu vào (${money(summary.totals?.ineligibleInputVat || 0)}) chưa đủ điều kiện khấu trừ thuế GTGT`}
          description={
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              {summary.inputVatAnalysis.reasonSummary.map((r: any) => (
                <div key={r.code}>
                  [{r.code}] {r.count} chứng từ - {money(r.vatAmount)}: {r.message} ({r.legalBasis})
                </div>
              ))}
            </div>
          }
        />
      )}

      {summary.citProjection?.warning && (
        <Alert type="warning" showIcon message={summary.citProjection.warning} />
      )}

      {summary.citProjection?.calculationMode === 'forecast' && Array.isArray(summary.citProjection?.missingAccountingData) && summary.citProjection.missingAccountingData.length > 0 && (
        <Alert
          type="info"
          showIcon
          message="Thuế TNDN đang hiển thị ước tính tạm"
          description={
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12 }}>
              {summary.citProjection.missingAccountingData.map((item: string, idx: number) => (
                <div key={idx}>- {item}</div>
              ))}
            </div>
          }
        />
      )}

      {showEvents && (
        <div className="transparent-table-card">
          <KTable
            rowKey="id"
            pagination={{ pageSize: 10 }}
            dataSource={events}
            columns={[
              { title: 'Thời gian', dataIndex: 'occurredAt', key: 'occurredAt', width: 145, render: (v: string) => String(v || '').replace('T', ' ').slice(0, 16) },
              { title: 'Ứng dụng', dataIndex: 'appCode', key: 'appCode', width: 82 },
              { title: 'Mã GD', dataIndex: 'externalId', key: 'externalId', width: 130 },
              {
                title: 'Bản chất',
                key: 'nature',
                width: 155,
                render: (_: unknown, r: TaxHubEvent) => <Tag color={r.businessNature === 'escrow_collection' ? 'purple' : r.businessNature === 'internal_test' ? 'default' : 'cyan'}>{BUSINESS_NATURE_LABELS[r.businessNature || ''] || r.businessNatureLabel || r.businessNature}</Tag>,
              },
              { title: 'Kênh', dataIndex: 'paymentChannel', key: 'paymentChannel', width: 88 },
              { title: 'Giá trị gốc', dataIndex: 'grossAmount', key: 'grossAmount', width: 112, render: money },
              { title: 'Phí TG', dataIndex: 'gatewayFee', key: 'gatewayFee', width: 95, render: money },
              { title: 'Thực nhận', dataIndex: 'netProceeds', key: 'netProceeds', width: 112, render: money },
              { title: 'GTGT', key: 'vat', width: 110, render: (_: unknown, r: TaxHubEvent) => r.vatAmount > 0 ? `${money(r.vatAmount)}` : '0 ₫' },
              {
                title: 'Đối soát',
                dataIndex: 'reconcileStatus',
                key: 'reconcileStatus',
                width: 118,
                render: (s: string) => {
                  const tag = RECONCILE_TAG[s] || { color: 'default', label: s };
                  return <Tag color={tag.color}>{tag.label}</Tag>;
                },
              },
              {
                title: '',
                key: 'act',
                width: 92,
                render: (_: unknown, r: TaxHubEvent) => (
                  <Button onClick={() => {
                    setReclassTarget(r);
                    setReclassPreview(null);
                    reclassForm.setFieldsValue({
                      businessNature: r.businessNature || 'service_prepayment',
                      grossAmount: r.grossAmount,
                      gatewayFee: r.gatewayFee,
                      note: '',
                    });
                  }}>Phân loại</Button>
                ),
              },
            ]}
          />
        </div>
      )}

      </>}

      <Modal title="Đồng bộ bút toán vào Sổ Cái" open={ledgerModal} onCancel={() => setLedgerModal(false)} footer={null} width={540}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14, fontSize: 13 }}>
          {ledgerPreview && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <span>Bút toán tạo mới: {ledgerPreview.createdCount}</span>
              <span>Bút toán cập nhật: {ledgerPreview.updatedCount}</span>
              <span>Đã đồng bộ bỏ qua: {ledgerPreview.skippedCount}</span>
              <span>Tổng phát sinh Nợ Có: {money(ledgerPreview.totalDebitPosted || 0)}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setLedgerModal(false)}>Đóng</Button>
            <Button type="primary" style={PRIMARY_BTN} disabled={!reportReady || syncingLedger || !((ledgerPreview?.createdCount || 0) + (ledgerPreview?.updatedCount || 0))} onClick={() => void confirmLedgerSync()}>Ghi sổ cái</Button>
          </div>
        </div>
      </Modal>

      <Modal title="Phân loại bản chất nghiệp vụ" open={Boolean(reclassTarget)} onCancel={() => setReclassTarget(null)} footer={null} width={540}>
        <Form form={reclassForm} layout="vertical" style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="businessNature" label="Bản chất nghiệp vụ" rules={[{ required: true }]}>
              <Select options={BUSINESS_NATURE_OPTIONS} />
            </Form.Item>
            <Form.Item name="grossAmount" label="Giá trị giao dịch gốc"><Input type="number" min={0} /></Form.Item>
            <Form.Item name="gatewayFee" label="Phí trung gian thực tế"><Input type="number" min={0} /></Form.Item>
            <Form.Item name="note" label="Lý do điều chỉnh"><Input placeholder="Ghi chú kiểm toán" /></Form.Item>
          </div>
          {reclassPreview?.afterTreatment && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12, fontSize: 13 }}>
              <span>Doanh thu trước thuế: {money(reclassPreview.afterTreatment.subtotalAmount)}</span>
              <span>Thuế GTGT: {money(reclassPreview.afterTreatment.vatAmount)}</span>
              <span>Thực nhận: {money(reclassPreview.afterTreatment.netReceivable)}</span>
              <span>Thu hộ sàn: {money(reclassPreview.afterTreatment.escrowLiabilityAmount)}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setReclassTarget(null)}>Hủy</Button>
            <Button onClick={() => void runReclassify(true)}>Xem trước</Button>
            <Button type="primary" style={PRIMARY_BTN} onClick={() => void runReclassify(false)}>Lưu phân loại</Button>
          </div>
        </Form>
      </Modal>

      <Modal title="Tính thử thuế" open={quoteOpen} onCancel={() => setQuoteOpen(false)} footer={null} width={520}>
        <Form form={quoteForm} layout="vertical" onFinish={runQuote} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="serviceCode" label="Dịch vụ" rules={[{ required: true }]}><Select options={serviceOptions} /></Form.Item>
            <Form.Item name="grossAmount" label="Số tiền giao dịch" rules={[{ required: true }]}><Input type="number" min={0} placeholder="VNĐ" /></Form.Item>
            <Form.Item name="paymentChannel" label="Kênh thanh toán" rules={[{ required: true }]}><Select options={[{ value: 'bank_manual', label: 'Chuyển khoản ngân hàng' }, { value: 'sepay', label: 'SePay' }, { value: 'pay2s', label: 'Pay2S' }, { value: 'payment_gateway', label: 'Cổng thanh toán / Ví điện tử' }, { value: 'ecommerce_cod', label: 'Thu hộ Sàn TMĐT / COD' }]} /></Form.Item>
            <Form.Item name="date" label="Ngày"><Input type="date" /></Form.Item>
          </div>
          {quoteRes && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12, fontSize: 13 }}>
              <span>Doanh thu chưa thuế: {money(quoteRes.subtotal)}</span>
              <span>GTGT ({quoteRes.vatLabel}): {money(quoteRes.vatAmount)}</span>
              <span>Phí cổng: {money(quoteRes.gatewayFee)}</span>
              <span>Thực nhận: {money(quoteRes.netProceeds)}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setQuoteOpen(false)}>Đóng</Button>
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN}>Tính</Button>
          </div>
        </Form>
      </Modal>

      <Modal
        title={`Quyết toán Thuế TNDN mẫu 03/TNDN - Năm ${citYear}`}
        open={citModalOpen}
        onCancel={() => leaveCitReport(() => setCitModalOpen(false))}
        footer={null}
        width={960}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: 13 }}>Năm quyết toán:</span>
              <Select
                value={citYear}
                style={{ width: 120 }}
                disabled={citSaving}
                onChange={(yr: string) => leaveCitReport(() => setCitYear(yr))}
                options={Array.from({ length: Number(todayIso().slice(0, 4)) - 2024 + 2 }, (_, i) => 2024 + i)
                  .map(y => ({ value: String(y), label: `Năm ${y}` }))}
              />
              {citReady && citData?.summary?.smeExemptApplied && <Tag color="success">Miễn thuế SME NQ 198</Tag>}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button
                icon={<DownloadOutlined />}
                disabled={!citReady || citSaving || citDirty || !citData?.summary || citData?.lockMismatch}
                onClick={() => void exportXml(citData)}
              >
                Xuất XML HTKK 03/TNDN
              </Button>
              <Button
                type="primary"
                style={PRIMARY_BTN}
                loading={citSaving}
                disabled={!citReady || citReadOnly}
                onClick={async () => {
                  setCitSaving(true);
                  try {
                    const { data } = await taxHubApi.saveCitFinalizationAdjustments({
                      year: citYear,
                      updatedAt: citData.updatedAt,
                      nonDeductibleItems: citNonDeduct,
                      lossCarryforwards: citLosses.map(({ year, lossAmount, usedPrior }) => ({ year, lossAmount, usedPrior })),
                      provisionalTaxPaid: citProvisionalPaid,
                      totalDecreaseAdjustments: citDecreaseAdj,
                      exemptIncome: citExemptIncome,
                    });
                    showCitReport(data);
                    message.success(`Đã lưu số liệu quyết toán 03/TNDN năm ${citYear}.`);
                  } catch (err: any) {
                    message.error(err?.response?.data?.message || 'Không lưu được điều chỉnh 03/TNDN.');
                  } finally {
                    setCitSaving(false);
                  }
                }}
              >
                Lưu điều chỉnh
              </Button>
            </div>
          </div>

          {!citReady && <div role="status">{citLoading ? 'Đang tải quyết toán…' : 'Không tải được dữ liệu. Hãy chọn lại năm hoặc mở lại quyết toán.'}</div>}
          {citReady && <>
            {citData.locked && <Alert type="warning" showIcon message={citData.lockMismatch
              ? 'Không xác nhận được số liệu đã chốt. Cần mở khóa, đối chiếu và chốt lại trước khi xuất.'
              : 'Tờ khai đã chốt. Cần mở khóa trước khi điều chỉnh.'} />}
            {citData.adjustmentError && <Alert type="error" showIcon message={citData.adjustmentError} />}
            {citDirty && <Alert type="warning" showIcon message="Lưu điều chỉnh để tính lại số thuế và xuất XML." />}
            {citData?.summary?.citWarning && (
              <Alert type="warning" showIcon message={citData.summary.citWarning} description={citData.summary.citBasis} />
            )}
            {!citDirty && citData?.summary && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14 }}>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>[A1] LN kế toán trước thuế</div>
                  <div style={{ fontSize: 16, marginTop: 2 }}>{money(citData.summary.A1_accountingProfitBeforeTax)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>[B12] Thu nhập chịu thuế</div>
                  <div style={{ fontSize: 16, marginTop: 2 }}>{money(citData.summary.B12_taxableIncomeBeforeLoss)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>[C4] Thu nhập tính thuế ({citData.summary.C6_citRatePercent}%)</div>
                  <div style={{ fontSize: 16, color: '#009688', marginTop: 2 }}>{money(citData.summary.C4_assessableIncome)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>[C9] Thuế TNDN phải nộp</div>
                  <div style={{ fontSize: 16, color: '#009688', marginTop: 2 }}>{money(citData.summary.C9_citPayable)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>[G1] Còn phải nộp / Nộp thừa</div>
                  <div style={{ fontSize: 16, color: citData.summary.G1_remainingTaxDue > 0 ? '#DC2626' : '#16A34A', marginTop: 2 }}>{money(citData.summary.G1_remainingTaxDue)}</div>
                </div>
              </div>
            )}

            {!citDirty && citData?.summary && citLosses.length > 0 && (
              <div>Đã chuyển kỳ này [C3] {money(citData.summary.C3_lossCarryforwardUsed)}. Còn được chuyển sang kỳ sau {money(citData.lossCarryforwards.reduce((sum: number, row: any) => sum + row.remaining, 0))}.</div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', alignItems: 'end', gap: 14 }}>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>[E1] Thuế TNDN đã tạm nộp trong năm (VND)</div>
                <Input disabled={citReadOnly} type="number" min={0} value={citProvisionalPaid} onChange={(e: any) => setCitProvisionalPaid(Number(e.target.value) || 0)} />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>[B8] Điều chỉnh giảm thu nhập chịu thuế (VND)</div>
                <Input disabled={citReadOnly} type="number" min={0} value={citDecreaseAdj} onChange={(e: any) => setCitDecreaseAdj(Number(e.target.value) || 0)} />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>[C2] Thu nhập miễn thuế (VND)</div>
                <Input aria-label="Thu nhập miễn thuế" disabled={citReadOnly} type="number" min={0} step={1} value={citExemptIncome} onChange={(e: any) => setCitExemptIncome(Number(e.target.value))} />
              </div>
            </div>
            <span style={{ fontSize: 13 }}>C2 được trừ trước khi chuyển lỗ. Không nhập lại khoản này ở B8. Số âm tại C4 là lỗ của năm, không phát sinh thuế phải nộp.</span>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13.5 }}>[B4] Chi phí không được trừ khi tính thuế TNDN</span>
                <Button disabled={citReadOnly} icon={<PlusOutlined />} onClick={() => setCitNonDeduct((cur) => [...cur, { description: '', amount: 0, basis: '' }])}>Thêm khoản chi</Button>
              </div>
              {citNonDeduct.map((item, idx) => (
                <div key={item.id || idx} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1.2fr auto', gap: 14 }}>
                  <Input disabled={citReadOnly} placeholder="Nội dung khoản chi không được trừ" value={item.description} onChange={(e: any) => setCitNonDeduct((cur) => cur.map((x, i) => i === idx ? { ...x, description: e.target.value } : x))} />
                  <Input disabled={citReadOnly} type="number" min={0} placeholder="Số tiền" value={item.amount} onChange={(e: any) => setCitNonDeduct((cur) => cur.map((x, i) => i === idx ? { ...x, amount: Number(e.target.value) || 0 } : x))} />
                  <Input disabled={citReadOnly} placeholder="Căn cứ / ghi chú" value={item.basis} onChange={(e: any) => setCitNonDeduct((cur) => cur.map((x, i) => i === idx ? { ...x, basis: e.target.value } : x))} />
                  <Button disabled={citReadOnly} danger icon={<DeleteOutlined />} aria-label="Xóa khoản chi" onClick={() => setCitNonDeduct((cur) => cur.filter((_, i) => i !== idx))} />
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13.5 }}>[03-2/TNDN] Chuyển lỗ từ các năm trước (tối đa 5 năm liên tục)</span>
                <Button disabled={citReadOnly || !nextLossYear} icon={<PlusOutlined />} onClick={() => nextLossYear && setCitLosses((cur) => [...cur, { year: nextLossYear, lossAmount: 0, usedPrior: 0 }])}>Thêm năm lỗ</Button>
              </div>
              <span style={{ fontSize: 13 }}>Mỗi năm một dòng. Nhập năm phát sinh, số lỗ và số đã chuyển các kỳ trước theo đồng.</span>
              {citLosses.map((item, idx) => (
                <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr 1.5fr auto', gap: 14 }}>
                  <Input disabled={citReadOnly} placeholder="Năm phát sinh lỗ" value={item.year} onChange={(e: any) => setCitLosses((cur) => cur.map((x, i) => i === idx ? { ...x, year: e.target.value } : x))} />
                  <Input disabled={citReadOnly} type="number" min={0} placeholder="Số lỗ phát sinh" value={item.lossAmount} onChange={(e: any) => setCitLosses((cur) => cur.map((x, i) => i === idx ? { ...x, lossAmount: Number(e.target.value) || 0 } : x))} />
                  <Input disabled={citReadOnly} type="number" min={0} placeholder="Đã chuyển kỳ trước" value={item.usedPrior} onChange={(e: any) => setCitLosses((cur) => cur.map((x, i) => i === idx ? { ...x, usedPrior: Number(e.target.value) || 0 } : x))} />
                  <Button disabled={citReadOnly} danger icon={<DeleteOutlined />} aria-label="Xóa năm lỗ" onClick={() => setCitLosses((cur) => cur.filter((_, i) => i !== idx))} />
                </div>
              ))}
            </div>
          </>}
        </div>
      </Modal>

      <Modal
        title={`Đối chiếu 3 chiều thuế GTGT kỳ ${fromDate} đến ${toDate}`}
        open={vatReconcileOpen}
        onCancel={() => setVatReconcileOpen(false)}
        footer={<div style={{ display: 'flex', justifyContent: 'flex-end' }}><Button onClick={() => setVatReconcileOpen(false)}>Đóng</Button></div>}
        width={1200}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          {vatReconcileLoading && <div style={{ color: 'var(--text-muted, #64748B)' }}>Đang tổng hợp dữ liệu đối chiếu Cổng HĐĐT, Bảng kê và Sổ Cái...</div>}
          {!vatReconcileLoading && vatReconcileData && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Tag color={vatReconcileData.overallStatus === 'matched' ? 'success' : 'warning'}>
                  {vatReconcileData.overallStatus === 'matched' ? 'Khớp số thuế đã đối chiếu' : 'Phát hiện chênh lệch cần rà soát'}
                </Tag>
                <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
                  So sánh lớp Cổng HĐĐT hoặc XML gốc, Bảng kê tờ khai 01/GTGT và Sổ Cái TK 1331, 33311
                </span>
              </div>

              <KTable
                rowKey="rowKey"
                pagination={false}
                disableCache
                dataSource={[
                  {
                    rowKey: 'out',
                    side: 'GTGT đầu ra (TK 33311)',
                    portal: vatReconcileData.output?.portal?.vatAmount || 0,
                    register: vatReconcileData.output?.register?.vatAmount || 0,
                    ledger: vatReconcileData.output?.ledger?.vatAmount || 0,
                    diffRegGl: vatReconcileData.output?.diffs?.registerVsLedger || 0,
                    note: `Hóa đơn cần rà soát ${vatReconcileData.output?.discrepancyCount || 0}, bút toán chưa ghép ${vatReconcileData.output?.glOnlyCount || 0}`,
                  },
                  {
                    rowKey: 'in',
                    side: 'GTGT đầu vào đủ điều kiện (TK 1331)',
                    portal: vatReconcileData.input?.portal?.eligibleVatAmount || 0,
                    register: vatReconcileData.input?.register?.vatAmount || 0,
                    ledger: vatReconcileData.input?.ledger?.vatAmount || 0,
                    diffRegGl: vatReconcileData.input?.diffs?.registerVsLedger || 0,
                    note: `HĐ cần kiểm tra khấu trừ: ${vatReconcileData.input?.ineligibleCount || 0} - HĐ XML chưa ghi sổ: ${vatReconcileData.input?.unpostedCount || 0}`,
                  },
                ]}
                columns={[
                  { title: 'Chiều đối chiếu', dataIndex: 'side', key: 'side' },
                  { title: 'Cổng HĐĐT / XML', dataIndex: 'portal', key: 'portal', align: 'right', render: (v: number) => money(v) },
                  { title: 'Bảng kê 01/GTGT', dataIndex: 'register', key: 'register', align: 'right', render: (v: number) => money(v) },
                  { title: 'Sổ Cái 1331 / 33311', dataIndex: 'ledger', key: 'ledger', align: 'right', render: (v: number) => money(v) },
                  {
                    title: 'Lệch Bảng kê - Sổ Cái',
                    dataIndex: 'diffRegGl',
                    key: 'diffRegGl',
                    align: 'right',
                    render: (v: number) => <span style={{ color: v === 0 ? '#16A34A' : '#DC2626' }}>{money(v)}</span>,
                  },
                  { title: 'Chi tiết rà soát', dataIndex: 'note', key: 'note',
                    render: (note: string) => <span style={{ display: 'block', maxWidth: 280, whiteSpace: 'normal' }}>{note}</span> },
                ]}
              />

              {(vatReconcileData.output?.registerDiscrepancyCount || 0) > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 14 }}>
                    Chênh lệch giữa hóa đơn và bảng kê theo nguồn tính, hiển thị {vatReconcileData.output.registerDiscrepancySample.length} trong {vatReconcileData.output.registerDiscrepancyCount} nhóm
                  </div>
                  <KTable
                    rowKey="key"
                    pagination={{ pageSize: 5 }}
                    disableCache
                    dataSource={vatReconcileData.output.registerDiscrepancySample}
                    columns={[
                      { title: 'Ngày', dataIndex: 'date', key: 'date' },
                      { title: 'Ứng dụng', dataIndex: 'appCode', key: 'appCode' },
                      { title: 'Nguồn tính', dataIndex: 'source', key: 'source' },
                      { title: 'Tham chiếu', dataIndex: 'reference', key: 'reference' },
                      { title: 'Hóa đơn', dataIndex: 'invoices', key: 'invoices', render: (v: string[]) => v.join(', ') || 'Chưa ghép trong kỳ' },
                      { title: 'GTGT hóa đơn', dataIndex: 'invoiceVat', key: 'invoiceVat', align: 'right', render: (v: number) => money(v) },
                      { title: 'GTGT bảng kê', dataIndex: 'registerVat', key: 'registerVat', align: 'right', render: (v: number) => money(v) },
                      { title: 'Chênh lệch', dataIndex: 'difference', key: 'difference', align: 'right', render: (v: number) => money(v) },
                    ]}
                  />
                </div>
              )}

              {(vatReconcileData.output?.discrepancySample?.length || 0) > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>Hóa đơn bán ra có số thuế lệch hoặc chưa ghép được với TK 33311, tối đa 25 dòng</div>
                  <KTable
                    rowKey="id"
                    pagination={{ pageSize: 5 }}
                    disableCache
                    dataSource={vatReconcileData.output.discrepancySample}
                    columns={[
                      { title: 'Ký hiệu', dataIndex: 'invoiceSeries', key: 'invoiceSeries' },
                      { title: 'Số hóa đơn', dataIndex: 'invoiceNumber', key: 'invoiceNumber' },
                      { title: 'Ngày phát hành', dataIndex: 'issuedDate', key: 'issuedDate' },
                      { title: 'Người mua', dataIndex: 'buyerName', key: 'buyerName' },
                      { title: 'Tiền hàng', dataIndex: 'subtotal', key: 'subtotal', align: 'right', render: (v: number) => money(v) },
                      { title: 'Thuế GTGT', dataIndex: 'vatAmount', key: 'vatAmount', align: 'right', render: (v: number) => money(v) },
                      { title: 'Thuế đã ghép', dataIndex: 'ledgerVat', key: 'ledgerVat', align: 'right', render: (v: number) => money(v) },
                      { title: 'Chênh lệch', dataIndex: 'difference', key: 'difference', align: 'right', render: (v: number) => money(v) },
                    ]}
                  />
                </div>
              )}

              {(vatReconcileData.input?.ineligibleSample?.length || 0) > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 13.5, color: '#DC2626' }}>Hóa đơn mua vào cần kiểm tra điều kiện khấu trừ</div>
                  <KTable
                    rowKey="id"
                    pagination={{ pageSize: 5 }}
                    disableCache
                    dataSource={vatReconcileData.input.ineligibleSample}
                    columns={[
                      { title: 'Số HĐ', dataIndex: 'invoiceNumber', key: 'invoiceNumber', width: 100 },
                      { title: 'Ngày HĐ', dataIndex: 'invoiceDate', key: 'invoiceDate', width: 120 },
                      { title: 'Nhà cung cấp', dataIndex: 'sellerName', key: 'sellerName' },
                      { title: 'Thuế GTGT', dataIndex: 'vatAmount', key: 'vatAmount', align: 'right', render: (v: number) => money(v) },
                      { title: 'Lý do', dataIndex: 'reason', key: 'reason' },
                    ]}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </Modal>

      <Modal
        title="Bút toán kết chuyển khấu trừ thuế GTGT cuối kỳ"
        open={vatClosingOpen}
        onCancel={() => setVatClosingOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setVatClosingOpen(false)}>Đóng</Button>
            {vatClosingData?.proposedEntry && !vatClosingData.alreadyPosted && !vatClosingData.postingProblem && !vatClosingLoading && (
              <Button
                type="primary"
                style={PRIMARY_BTN}
                loading={vatClosingPosting}
                onClick={() => void postVatClosing()}
              >
                Ghi bút toán vào Sổ Cái
              </Button>
            )}
          </div>
        }
        width={760}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          {vatClosingLoading && <div style={{ color: 'var(--text-muted, #64748B)' }}>Đang tính toán chỉ tiêu 01/GTGT...</div>}
          {!vatClosingLoading && vatClosingData && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>[22] Khấu trừ kỳ trước chuyển sang</div>
                  <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)', marginTop: 2 }}>{money(vatClosingData.indicators?.ct22_priorCarriedVat || 0)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>[25] GTGT đầu vào được khấu trừ</div>
                  <div style={{ fontSize: 15, color: '#16A34A', marginTop: 2 }}>{money(vatClosingData.indicators?.ct25_deductibleInputVat || 0)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>[35] GTGT đầu ra kỳ này</div>
                  <div style={{ fontSize: 15, color: '#009688', marginTop: 2 }}>{money(vatClosingData.indicators?.ct35_outputVat || 0)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Số tiền kết chuyển (Nợ 33311 / Có 1331)</div>
                  <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)', marginTop: 2 }}>{money(vatClosingData.indicators?.nettingAmount || 0)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>[40] Thuế GTGT phải nộp kỳ này</div>
                  <div style={{ fontSize: 15, color: '#DC2626', marginTop: 2 }}>{money(vatClosingData.indicators?.ct40_vatPayable || 0)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>[43] Còn được khấu trừ chuyển kỳ sau</div>
                  <div style={{ fontSize: 15, color: '#0284C7', marginTop: 2 }}>{money(vatClosingData.indicators?.ct43_vatCarryForward || 0)}</div>
                </div>
              </div>

              {vatClosingData.postingProblem && <span>{vatClosingData.postingProblem}</span>}
              {vatClosingData.alreadyPosted && (
                <Tag color="success">
                  Kỳ này đã ghi bút toán {vatClosingData.existingVoucher?.voucherCode} ngày {vatClosingData.existingVoucher?.entryDate} ({money(vatClosingData.existingVoucher?.amount || 0)}).
                </Tag>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '180px 1fr', gap: 12, alignItems: 'center' }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Ngày hạch toán</span>
                <Input type="date" value={vatClosingDate} onChange={(e: any) => setVatClosingDate(e.target.value)} style={{ width: 180 }} />
              </div>

              {vatClosingData.proposedEntry ? (
                <KTable
                  rowKey="voucherCode"
                  pagination={false}
                  disableCache
                  dataSource={[vatClosingData.proposedEntry]}
                  columns={[
                    { title: 'Số CT', dataIndex: 'voucherCode', key: 'voucherCode', width: 130 },
                    { title: 'TK Nợ', dataIndex: 'debitAccount', key: 'debitAccount', width: 85 },
                    { title: 'TK Có', dataIndex: 'creditAccount', key: 'creditAccount', width: 85 },
                    { title: 'Số tiền', dataIndex: 'amount', key: 'amount', align: 'right', width: 130, render: (v: number) => money(v) },
                    { title: 'Diễn giải', dataIndex: 'description', key: 'description' },
                  ]}
                />
              ) : (
                <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
                  Không phát sinh số thuế GTGT khấu trừ cần kết chuyển trong kỳ này (số kết chuyển bằng 0).
                </div>
              )}
            </>
          )}
        </div>
      </Modal>

      <Modal
        title={`Mở khóa tờ khai ${htkkForm} kỳ ${currentPeriodKey}`}
        open={unlockModalOpen}
        onCancel={() => setUnlockModalOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setUnlockModalOpen(false)}>Hủy</Button>
            <Button type="primary" style={PRIMARY_BTN} disabled={!canManageReturn || !unlockReason.trim()} onClick={() => void handleUnlockCurrentReturn()}>Xác nhận mở khóa</Button>
          </div>
        }
        width={480}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
          <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Lý do mở khóa tờ khai</span>
          <Input
            value={unlockReason}
            placeholder="Nhập lý do điều chỉnh hoặc kê khai bổ sung"
            onChange={(e: any) => setUnlockReason(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        title={`Kiểm tra tờ khai ${htkkCheckResult?.formCode || htkkForm}`}
        open={htkkCheckOpen}
        onCancel={() => setHtkkCheckOpen(false)}
        footer={<div style={{ display: 'flex', justifyContent: 'flex-end' }}><Button onClick={() => setHtkkCheckOpen(false)}>Đóng</Button></div>}
        width={620}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          {htkkCheckResult?.canExport ? (
            <>
              <Tag color="success">Tệp XML {htkkCheckResult.formCode || htkkForm} đạt kiểm tra cấu trúc và đã được tải về</Tag>
              <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13.5, color: 'var(--text-secondary, #475569)' }}>
                {(htkkCheckResult.stepsAfterDownload || []).map((step: string, idx: number) => (
                  <li key={idx}>{step}</li>
                ))}
              </ol>
            </>
          ) : (
            <>
              <Tag color="error">Phát hiện {htkkCheckResult?.errorCount || 0} lỗi cần sửa trước khi xuất XML HTKK</Tag>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(htkkCheckResult?.problems || []).map((p: any, idx: number) => (
                  <div key={`${p.code}-${idx}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <span style={{ fontSize: 13.5, color: p.severity === 'error' ? '#DC2626' : '#D97706' }}>{p.text}</span>
                    {p.route && (
                      <Button onClick={() => { setHtkkCheckOpen(false); window.location.assign(p.route); }}>
                        {p.linkLabel || 'Mở chỗ sửa'}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
};

// 3. Dung trong Tai chinh -> Thue -> Thue nha thau (/admin/finance/tax/contractor)
export const ForeignVendorFctPanel: React.FC = () => {
  const [policy, setPolicy] = useState<TaxHubPolicy | null>(null);
  const [fctAlerts, setFctAlerts] = useState<TaxHubBankTx[]>([]);
  const [fromDate, setFromDate] = useState(monthStartIso());
  const [toDate, setToDate] = useState(todayIso());
  const [vendorModal, setVendorModal] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const load = async () => {
    try {
      const [polRes, txRes] = await Promise.all([
        taxHubApi.getPolicy(),
        taxHubApi.listBankTransactions({ transferType: 'out', limit: 100 }),
      ]);
      setPolicy(polRes.data.policy || null);
      setFctAlerts((txRes.data.data || []).filter((t) => (t.flags || []).includes('FCT_REQUIRED')));
    } catch {
      // ignore for non-admin
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (!policy) return null;

  const saveVendors = async (next: TaxHubPolicy) => {
    setSaving(true);
    try {
      const { data } = await taxHubApi.savePolicy(next, 'Cập nhật NCC nước ngoài');
      setPolicy(data.policy);
      message.success('Đã lưu danh sách NCC nước ngoài.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được.');
    } finally {
      setSaving(false);
    }
  };

  const exportNtnnXml = async () => {
    if (!fromDate || !toDate || fromDate > toDate) {
      message.error('Chọn khoảng ngày kỳ khai thuế nhà thầu hợp lệ trước khi xuất XML.');
      return;
    }
    try {
      const { data } = await taxHubApi.exportHtkkXml('01_NTNN', {
        from: fromDate,
        to: toDate,
        period: fromDate.slice(0, 7),
      });
      downloadFile(`HTKK_01_NTNN_${fromDate}_${toDate}.xml`, new Blob([data], { type: 'application/xml;charset=utf-8' }));
      message.success(`Đã xuất 01/NTNN XML kỳ ${fromDate} đến ${toDate}. Hãy kiểm tra lại trên phần mềm HTKK chính thức trước khi nộp.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không xuất được XML.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 12 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Button onClick={() => setVendorModal(true)}>NCC nước ngoài</Button>
        <Input aria-label="Từ ngày kỳ 01/NTNN" type="date" value={fromDate} onChange={(e: any) => setFromDate(e.target.value)} style={{ width: 145 }} />
        <Input aria-label="Đến ngày kỳ 01/NTNN" type="date" value={toDate} onChange={(e: any) => setToDate(e.target.value)} style={{ width: 145 }} />
        <Button icon={<DownloadOutlined />} onClick={() => void exportNtnnXml()}>Xuất XML 01/NTNN</Button>
        {fctAlerts.length > 0 && <Tag color="error">{fctAlerts.length} khoản chi nước ngoài từ sao kê cần khai FCT</Tag>}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
        Tệp XML 01/NTNN lọc theo ngày thanh toán trong khoảng đã chọn; bắt buộc mở kiểm tra trên phần mềm HTKK chính thức trước khi nộp.
      </div>

      <Modal title="Danh sách nhà cung cấp nước ngoài" open={vendorModal} onCancel={() => setVendorModal(false)} footer={null} width={680}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button icon={<PlusOutlined />} onClick={() => { form.resetFields(); form.setFieldsValue({ country: 'US' }); setAddOpen(true); }}>Thêm NCC</Button>
          </div>
          <KTable
            rowKey="id"
            pagination={{ pageSize: 10, showSizeChanger: true }}
            disableCache
            dataSource={policy.fct.foreignVendors}
            columns={[
              { title: 'Nhà cung cấp', dataIndex: 'name', key: 'name' },
              { title: 'Quốc gia', dataIndex: 'country', key: 'country', width: 85 },
              { title: 'Từ khóa sao kê', key: 'kw', render: (_: unknown, r: any) => (r.matchKeywords || []).join(', ') },
              {
                title: 'Tự nộp VAT',
                key: 'selfVat',
                width: 105,
                render: (_: unknown, r: any) => (
                  <Switch checked={Boolean(r.selfDeclaresVnVat)} onChange={(v) => { const next = structuredClone(policy); const hit = next.fct.foreignVendors.find((item: any) => item.id === r.id); if (hit) hit.selfDeclaresVnVat = v; void saveVendors(next); }} />
                ),
              },
              {
                title: '',
                key: 'del',
                width: 48,
                render: (_: unknown, _r: any, idx: number) => (
                  <Button icon={<DeleteOutlined />} style={{ width: 32, height: 32, padding: 0 }} disabled={saving} onClick={() => { const next = structuredClone(policy); next.fct.foreignVendors.splice(idx, 1); void saveVendors(next); }} />
                ),
              },
            ]}
          />
        </div>
      </Modal>

      <Modal title="Thêm nhà cung cấp nước ngoài" open={addOpen} onCancel={() => setAddOpen(false)} footer={null} width={460}>
        <Form form={form} layout="vertical" style={{ marginTop: 14 }} onFinish={(v: any) => {
          const next = structuredClone(policy);
          next.fct.foreignVendors.push({
            id: `vendor-${crypto.randomUUID()}`,
            name: v.name,
            country: v.country || 'US',
            matchKeywords: String(v.keywords || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
            businessType: 'services',
            selfDeclaresVnVat: false,
            defaultFilingMode: 'monthly',
          });
          setAddOpen(false);
          void saveVendors(next);
        }}>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
            <Form.Item name="name" label="Tên NCC" rules={[{ required: true }]}><Input placeholder="Cloudflare" /></Form.Item>
            <Form.Item name="country" label="Quốc gia"><Input placeholder="US" /></Form.Item>
          </div>
          <Form.Item name="keywords" label="Từ khóa trên sao kê" rules={[{ required: true }]}><Input placeholder="CLOUDFLARE, CF" /></Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setAddOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN}>Lưu</Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};
