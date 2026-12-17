import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { WarningOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { Button, DatePicker, Form, Input, Modal, Select, Spin, message } from '../custom-ui';
import { alertsApi, systemApi, type CompanyProfile } from '../api/endpoints';
import { useAuth } from '../context/AuthContext';
import { emitLocalDomainInvalidation } from '../services/domainEvents';

export const ACCOUNTING_PROFILE_GATE_EVENT = 'kiyovn:open-accounting-profile-gate';
export const ACCOUNTING_PROFILE_SAVED_EVENT = 'kiyovn:accounting-profile-saved';

export function emitAccountingProfileGateOpen(errorMessage = ''): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(ACCOUNTING_PROFILE_GATE_EVENT, { detail: { message: errorMessage } }));
  } catch {}
}

export function normalizeVatMethodValue(raw: unknown): string {
  const s = String(raw || '').trim();
  if (s === 'Khấu trừ' || s === 'Khấu trừ GTGT') return 'deduction';
  if (s === 'Trực tiếp trên doanh thu') return 'direct_revenue';
  if (s === 'Trực tiếp trên giá trị gia tăng' || s === 'Trực tiếp trên GTGT') return 'direct_added_value';
  if (s === 'Chưa áp dụng / phương pháp khác') return 'other';
  return s;
}

export function normalizeCitMethodValue(raw: unknown): string {
  const s = String(raw || '').trim();
  if (s === 'Theo thu nhập tính thuế' || s === 'Thu nhập tính thuế') return 'taxable_income';
  if (s === 'Theo tỷ lệ phần trăm trên doanh thu' || s === 'Tỷ lệ phần trăm trên doanh thu' || s === 'Tỷ lệ % trên doanh thu') return 'revenue_percentage';
  if (s === 'Khác' || s === 'Phương pháp khác') return 'other';
  return s;
}

const LEGAL_FORM_OPTIONS = [
  { value: 'joint_stock', label: 'Công ty cổ phần' },
  { value: 'llc_single', label: 'Công ty TNHH một thành viên' },
  { value: 'llc_multiple', label: 'Công ty TNHH từ hai thành viên' },
  { value: 'private_enterprise', label: 'Doanh nghiệp tư nhân' },
  { value: 'partnership', label: 'Công ty hợp danh' },
  { value: 'household_business', label: 'Hộ kinh doanh / cá nhân kinh doanh' },
  { value: 'cooperative', label: 'Hợp tác xã' },
  { value: 'state_owned_enterprise', label: 'Doanh nghiệp nhà nước' },
  { value: 'public_company', label: 'Công ty đại chúng' },
  { value: 'foreign_invested', label: 'Doanh nghiệp có vốn đầu tư nước ngoài' },
  { value: 'branch', label: 'Chi nhánh / đơn vị phụ thuộc' },
  { value: 'nonprofit_organization', label: 'Tổ chức xã hội / phi lợi nhuận' },
  { value: 'public_unit', label: 'Đơn vị sự nghiệp / đơn vị công' },
  { value: 'foreign_representative_office', label: 'Văn phòng đại diện nước ngoài' },
  { value: 'other', label: 'Loại hình khác' },
];

const COMPANY_SIZE_OPTIONS = [
  { value: 'micro', label: 'Siêu nhỏ (tối đa 10 lao động, vốn ≤ 3 tỷ hoặc doanh thu ≤ 10 tỷ)' },
  { value: 'small', label: 'Nhỏ (tối đa 50 lao động TM-DV, DT ≤ 100 tỷ / Vốn ≤ 50 tỷ)' },
  { value: 'medium', label: 'Vừa (tối đa 100 lao động TM-DV, DT ≤ 300 tỷ / Vốn ≤ 100 tỷ)' },
  { value: 'large', label: 'Lớn (trên 100 lao động hoặc vượt ngưỡng vừa)' },
  { value: 'not_applicable', label: 'Không áp dụng quy mô doanh nghiệp nhỏ và vừa' },
];

const VAT_METHOD_OPTIONS = [
  { value: 'deduction', label: 'Khấu trừ GTGT' },
  { value: 'direct_revenue', label: 'Trực tiếp trên doanh thu' },
  { value: 'direct_added_value', label: 'Trực tiếp trên giá trị gia tăng' },
  { value: 'other', label: 'Phương pháp khác' },
];

function computeAllowedRegimes(legalForm: string, companySize: string, fiscalMonth: number | null, fiscalDay: number | null) {
  const labels: Record<string, string> = {
    TT99: 'Thông tư 99/2025/TT-BTC',
    TT133: 'Thông tư 133/2016/TT-BTC',
    TT132: 'Thông tư 132/2018/TT-BTC (DN siêu nhỏ trước 01/07/2026)',
    TT58: 'Thông tư 58/2026/TT-BTC (DN siêu nhỏ từ 01/07/2026)',
    TT24: 'Thông tư 24 (HTX trước 2025)',
    TT71: 'Thông tư 71 (Hợp tác xã từ 2025)',
    TT152: 'Thông tư 152 (Hộ kinh doanh)',
    other: 'Chế độ kế toán đặc thù khác',
  };
  const nowYear = new Date().getFullYear();
  const m = Number(fiscalMonth);
  const d = Number(fiscalDay);
  const startDate = Number.isInteger(m) && m >= 1 && m <= 12 && Number.isInteger(d) && d >= 1 && d <= 31
    ? `${nowYear}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    : `${nowYear}-01-01`;
  const micro = startDate >= '2026-07-01' ? ['TT58'] : ['TT132'];
  let codes: string[] = ['TT99', 'TT133', 'other'];
  if (legalForm === 'household_business') codes = ['TT152', 'other'];
  else if (legalForm === 'cooperative') codes = [startDate >= '2025-01-01' ? 'TT71' : 'TT24', ...(companySize === 'large' ? ['TT133'] : []), 'other'];
  else if (legalForm === 'state_owned_enterprise' || legalForm === 'public_company') codes = ['TT99', 'other'];
  else if (['nonprofit_organization', 'public_unit', 'foreign_representative_office'].includes(legalForm)) codes = ['other'];
  else if (legalForm === 'branch') codes = ['TT99', 'TT133', ...micro, 'other'];
  else if (legalForm === 'other') codes = ['TT99', 'TT133', ...micro, 'TT24', 'TT152', 'other'];
  else if (companySize === 'micro') codes = ['TT99', 'TT133', ...micro, 'other'];
  else if (companySize === 'small' || companySize === 'medium') codes = ['TT99', 'TT133', 'other'];
  else if (companySize === 'large') codes = ['TT99', 'other'];
  return codes.map((c) => ({ value: c, label: labels[c] || c }));
}

interface AccountingProfileFormProps {
  initialProfile: CompanyProfile | null;
  errorBannerText?: string;
  submitLabel?: string;
  onSaved: (profile: CompanyProfile) => void;
  onCancel?: () => void;
}

const AccountingProfileFormBody: React.FC<AccountingProfileFormProps> = ({
  initialProfile,
  errorBannerText,
  submitLabel = 'Lưu Hồ sơ kế toán',
  onSaved,
  onCancel,
}) => {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [legalForm, setLegalForm] = useState<string>(initialProfile?.legalForm || '');
  const [companySize, setCompanySize] = useState<string>(initialProfile?.companySize || '');
  const [accountingRegime, setAccountingRegime] = useState<string>(initialProfile?.accountingRegime || 'TT99');
  const [fiscalMonth, setFiscalMonth] = useState<number>(Number(initialProfile?.fiscalYearStartMonth || 1));
  const [fiscalDay, setFiscalDay] = useState<number>(Number(initialProfile?.fiscalYearStartDay || 1));
  const [vatMethod, setVatMethod] = useState<string>(normalizeVatMethodValue(initialProfile?.vatMethod) || 'deduction');

  useEffect(() => {
    if (!initialProfile) return;
    const lf = initialProfile.legalForm || '';
    const cs = initialProfile.companySize || '';
    const fm = Number(initialProfile.fiscalYearStartMonth || 1);
    const fd = Number(initialProfile.fiscalYearStartDay || 1);
    const vm = normalizeVatMethodValue(initialProfile.vatMethod) || 'deduction';
    const ar = initialProfile.accountingRegime || 'TT99';
    setLegalForm(lf);
    setCompanySize(cs);
    setFiscalMonth(fm);
    setFiscalDay(fd);
    setVatMethod(vm);
    setAccountingRegime(ar);
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
    form.setFieldsValue({
      companyName: initialProfile.companyName || initialProfile.fullName || '',
      taxCode: initialProfile.taxCode || '',
      legalForm: lf || undefined,
      companySize: cs || undefined,
      industry: initialProfile.industry || '',
      accountingRegime: ar || undefined,
      accountingEffectiveDate: initialProfile.accountingEffectiveDate || today,
      fiscalYearStartMonth: fm,
      fiscalYearStartDay: fd,
      vatMethod: vm || undefined,
      legalFormOther: initialProfile.legalFormOther || '',
      accountingRegimeOther: initialProfile.accountingRegimeOther || '',
      vatMethodOther: initialProfile.vatMethodOther || '',
      citMethod: normalizeCitMethodValue(initialProfile.citMethod) || 'taxable_income',
    });
  }, [initialProfile, form]);

  const regimeChoices = useMemo(
    () => computeAllowedRegimes(legalForm, companySize, fiscalMonth, fiscalDay),
    [legalForm, companySize, fiscalMonth, fiscalDay],
  );

  const handleFinish = async (vals: any) => {
    if (saving || !initialProfile) return;
    setSaving(true);
    try {
      const payload: CompanyProfile = {
        ...initialProfile,
        companyName: String(vals.companyName || '').trim(),
        fullName: initialProfile.fullName || String(vals.companyName || '').trim(),
        taxCode: String(vals.taxCode || '').trim(),
        legalForm: String(vals.legalForm || '').trim() as CompanyProfile['legalForm'],
        legalFormOther: String(vals.legalFormOther || '').trim(),
        companySize: String(vals.companySize || '').trim() as CompanyProfile['companySize'],
        industry: String(vals.industry || '').trim(),
        accountingRegime: String(vals.accountingRegime || '').trim() as CompanyProfile['accountingRegime'],
        accountingRegimeOther: String(vals.accountingRegimeOther || '').trim(),
        accountingEffectiveDate: String(vals.accountingEffectiveDate || '').trim(),
        fiscalYearStartMonth: Number(vals.fiscalYearStartMonth || 1),
        fiscalYearStartDay: Number(vals.fiscalYearStartDay || 1),
        vatMethod: normalizeVatMethodValue(vals.vatMethod) as CompanyProfile['vatMethod'],
        vatMethodOther: String(vals.vatMethodOther || '').trim(),
        citMethod: (normalizeCitMethodValue(vals.citMethod || initialProfile.citMethod) || 'taxable_income') as CompanyProfile['citMethod'],
      };
      const res = await systemApi.saveCompanyProfile(payload);
      const saved = res.data.profile;
      await alertsApi.evaluate({}).catch(() => {});
      try {
        window.dispatchEvent(new CustomEvent(ACCOUNTING_PROFILE_SAVED_EVENT, { detail: { profile: saved } }));
      } catch {}
      emitLocalDomainInvalidation(['alerts', 'system', 'finance', 'overviews']);
      message.success('Đã lưu Hồ sơ kế toán doanh nghiệp.');
      onSaved(saved);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Chưa lưu được Hồ sơ kế toán. Vui lòng kiểm tra các trường bắt buộc.');
    } finally {
      setSaving(false);
    }
  };

  const missingLabels = initialProfile?.accountingProfileMissing || [];

  return (
    <Form form={form} layout="vertical" onFinish={handleFinish} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div
        role="alert"
        style={{
          padding: '10px 12px',
          borderRadius: 6,
          background: '#FEF2F2',
          border: '1px solid #FCA5A5',
          color: '#B91C1C',
          fontSize: 13.5,
          display: 'flex',
          alignItems: 'flex-start',
          gap: 8,
        }}
      >
        <WarningOutlined style={{ marginTop: 2, flexShrink: 0 }} />
        <span>
          {errorBannerText || (
            missingLabels.length > 0
              ? `Cảnh báo đỏ: Doanh nghiệp chưa hoàn tất Hồ sơ kế toán (${missingLabels.join(', ')}). Cần khai báo đầy đủ để chọn đúng chế độ sổ sách và tiếp tục thao tác.`
              : 'Vui lòng kiểm tra và hoàn tất thông tin pháp nhân và chế độ kế toán.'
          )}
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(265px, 1fr))', gap: '12px 14px' }}>
        <Form.Item name="companyName" label="Tên doanh nghiệp đầy đủ" rules={[{ required: true, message: 'Nhập tên doanh nghiệp' }]} style={{ gridColumn: '1 / -1', margin: 0 }}>
          <Input placeholder="Ví dụ: Công ty Cổ phần KIYOVN" />
        </Form.Item>
        <Form.Item name="taxCode" label="Mã số thuế" rules={[{ required: true, message: 'Nhập mã số thuế' }]} style={{ margin: 0 }}>
          <Input placeholder="10 hoặc 13 chữ số" />
        </Form.Item>
        <Form.Item name="legalForm" label="Loại hình pháp nhân" rules={[{ required: true, message: 'Chọn loại hình pháp nhân' }]} style={{ margin: 0 }}>
          <Select
            placeholder="Chọn loại hình pháp nhân"
            options={LEGAL_FORM_OPTIONS}
            onChange={(val: string) => {
              setLegalForm(val);
              const nextChoices = computeAllowedRegimes(val, companySize, fiscalMonth, fiscalDay);
              if (!nextChoices.some((c) => c.value === accountingRegime) && nextChoices[0]) {
                setAccountingRegime(nextChoices[0].value);
                form.setFieldsValue({ accountingRegime: nextChoices[0].value });
              }
            }}
          />
        </Form.Item>
        {legalForm === 'other' && (
          <Form.Item name="legalFormOther" label="Mô tả loại hình pháp nhân khác" rules={[{ required: true, message: 'Nhập mô tả loại hình' }]} style={{ margin: 0 }}>
            <Input placeholder="Ghi rõ loại hình" />
          </Form.Item>
        )}
        <Form.Item name="companySize" label="Quy mô doanh nghiệp" rules={[{ required: true, message: 'Chọn quy mô doanh nghiệp' }]} style={{ margin: 0 }}>
          <Select
            placeholder="Chọn quy mô"
            options={COMPANY_SIZE_OPTIONS}
            onChange={(val: string) => {
              setCompanySize(val);
              const nextChoices = computeAllowedRegimes(legalForm, val, fiscalMonth, fiscalDay);
              if (!nextChoices.some((c) => c.value === accountingRegime) && nextChoices[0]) {
                setAccountingRegime(nextChoices[0].value);
                form.setFieldsValue({ accountingRegime: nextChoices[0].value });
              }
            }}
          />
        </Form.Item>
        <Form.Item name="industry" label="Ngành nghề chính" rules={[{ required: true, message: 'Nhập ngành nghề kinh doanh' }]} style={{ margin: 0 }}>
          <Input placeholder="Ví dụ: Lập trình máy tính khác (6219)" />
        </Form.Item>
        <Form.Item name="accountingRegime" label="Chế độ kế toán áp dụng" rules={[{ required: true, message: 'Chọn chế độ kế toán' }]} style={{ margin: 0 }}>
          <Select
            placeholder="Chọn chế độ kế toán"
            options={regimeChoices}
            onChange={(val: string) => setAccountingRegime(val)}
          />
        </Form.Item>
        {accountingRegime === 'other' && (
          <Form.Item name="accountingRegimeOther" label="Mô tả chế độ kế toán khác" rules={[{ required: true, message: 'Nhập chế độ kế toán' }]} style={{ margin: 0 }}>
            <Input placeholder="Ghi rõ chế độ kế toán" />
          </Form.Item>
        )}
        <Form.Item name="vatMethod" label="Phương pháp thuế GTGT" rules={[{ required: true, message: 'Chọn phương pháp thuế GTGT' }]} style={{ margin: 0 }}>
          <Select
            placeholder="Chọn phương pháp tính thuế GTGT"
            options={VAT_METHOD_OPTIONS}
            onChange={(val: string) => setVatMethod(val)}
          />
        </Form.Item>
        {vatMethod === 'other' && (
          <Form.Item name="vatMethodOther" label="Mô tả phương pháp thuế GTGT" rules={[{ required: true, message: 'Nhập phương pháp thuế GTGT' }]} style={{ margin: 0 }}>
            <Input placeholder="Ghi rõ phương pháp thuế" />
          </Form.Item>
        )}
        {accountingRegime === 'TT58' && (
          <Form.Item name="citMethod" label="Phương pháp thuế TNDN" rules={[{ required: true, message: 'Chọn phương pháp TNDN' }]} style={{ margin: 0 }}>
            <Select options={[{ value: 'revenue_percentage', label: 'Tỷ lệ phần trăm trên doanh thu' }, { value: 'taxable_income', label: 'Thu nhập tính thuế' }]} />
          </Form.Item>
        )}
        <Form.Item name="accountingEffectiveDate" label="Ngày bắt đầu áp dụng chế độ kế toán" rules={[{ required: true, message: 'Chọn ngày bắt đầu' }]} style={{ margin: 0 }}>
          <DatePicker style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="fiscalYearStartMonth" label="Tháng đầu năm tài chính" rules={[{ required: true, message: 'Chọn tháng' }]} style={{ margin: 0 }}>
          <Select
            options={Array.from({ length: 12 }, (_, idx) => ({ value: idx + 1, label: `Tháng ${idx + 1}` }))}
            onChange={(val: number) => setFiscalMonth(Number(val))}
          />
        </Form.Item>
        <Form.Item name="fiscalYearStartDay" label="Ngày đầu năm tài chính" rules={[{ required: true, message: 'Chọn ngày' }]} style={{ margin: 0 }}>
          <Select
            options={Array.from({ length: 31 }, (_, idx) => ({ value: idx + 1, label: `Ngày ${idx + 1}` }))}
            onChange={(val: number) => setFiscalDay(Number(val))}
          />
        </Form.Item>
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
        {onCancel && (
          <Button onClick={onCancel} disabled={saving}>Đóng</Button>
        )}
        <Button type="primary" htmlType="submit" loading={saving} icon={<CheckCircleOutlined />}>
          {submitLabel}
        </Button>
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
        Căn cứ phân loại quy mô theo Điều 5 Nghị định 80/2021/NĐ-CP và chế độ kế toán theo Thông tư 99/2025/TT-BTC, Thông tư 133/2016/TT-BTC.
      </div>
    </Form>
  );
};

export const PREREQUISITE_REPAIR_EVENT = 'kiyovn:open-prerequisite-repair';

interface PrerequisiteRepairDetail {
  kind: 'shop_source' | 'period_lock' | 'digital_cert' | 'bank_account';
  message: string;
}

export const AccountingProfileModalHost: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [profile, setProfile] = useState<CompanyProfile | null>(null);
  const [errorBannerText, setErrorBannerText] = useState('');
  const [repairDetail, setRepairDetail] = useState<PrerequisiteRepairDetail | null>(null);

  const openModalWithMessage = useCallback((msg: string) => {
    setErrorBannerText(msg);
    setOpen(true);
    setLoading(true);
    void systemApi.getCompanyProfile()
      .then((res) => setProfile(res.data.profile))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ message?: string }>).detail;
      openModalWithMessage(String(detail?.message || ''));
    };
    const repairHandler = (ev: Event) => {
      const detail = (ev as CustomEvent<PrerequisiteRepairDetail>).detail;
      if (detail?.kind) setRepairDetail(detail);
    };
    window.addEventListener(ACCOUNTING_PROFILE_GATE_EVENT, handler);
    window.addEventListener(PREREQUISITE_REPAIR_EVENT, repairHandler);
    return () => {
      window.removeEventListener(ACCOUNTING_PROFILE_GATE_EVENT, handler);
      window.removeEventListener(PREREQUISITE_REPAIR_EVENT, repairHandler);
    };
  }, [openModalWithMessage]);

  const navigateToFixRoute = (route: string) => {
    setRepairDetail(null);
    const base = String((import.meta as any).env?.BASE_URL || '/').replace(/\/+$/, '');
    window.location.href = `${base}${route}`;
  };

  const repairMeta = useMemo(() => {
    if (!repairDetail) return null;
    if (repairDetail.kind === 'shop_source') {
      return {
        title: 'Thiếu Nguồn thu trước khi thao tác',
        actionLabel: 'Mở trang Thiết lập Nguồn thu',
        route: '/admin/finance/cash/settings?tab=shops',
      };
    }
    if (repairDetail.kind === 'period_lock') {
      return {
        title: 'Kỳ kế toán đã khóa sổ',
        actionLabel: 'Mở trang Mở khóa kỳ kế toán',
        route: '/admin/finance/general/period-close',
      };
    }
    if (repairDetail.kind === 'digital_cert') {
      return {
        title: 'Thiếu hoặc lỗi Chứng thư số',
        actionLabel: 'Mở trang Chữ ký số',
        route: '/admin/digital-signature/certificates',
      };
    }
    return {
      title: 'Thiếu Tài khoản ngân hàng hợp lệ',
      actionLabel: 'Mở trang Tài khoản ngân hàng',
      route: '/admin/finance/cash/bank',
    };
  }, [repairDetail]);

  return (
    <>
      <Modal
        open={open}
        title="Hoàn tất Hồ sơ kế toán doanh nghiệp"
        onCancel={() => setOpen(false)}
        footer={null}
        width={900}
        destroyOnClose
      >
        {loading && !profile ? (
          <div style={{ padding: 32, display: 'flex', justifyContent: 'center' }}>
            <Spin />
          </div>
        ) : (
          <AccountingProfileFormBody
            initialProfile={profile}
            errorBannerText={errorBannerText}
            submitLabel="Lưu Hồ sơ kế toán và Tiếp tục"
            onSaved={() => setOpen(false)}
            onCancel={() => setOpen(false)}
          />
        )}
      </Modal>
      <Modal
        open={Boolean(repairDetail && repairMeta)}
        title={repairMeta?.title || 'Cần xử lý điều kiện trước khi tiếp tục'}
        onCancel={() => setRepairDetail(null)}
        footer={null}
        width={560}
        destroyOnClose
      >
        {repairDetail && repairMeta && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ padding: '10px 12px', borderRadius: 6, background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#B91C1C', fontSize: 13.5 }}>
              {repairDetail.message}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setRepairDetail(null)}>Đóng</Button>
              <Button type="primary" onClick={() => navigateToFixRoute(repairMeta.route)}>
                {repairMeta.actionLabel}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
};

export const FinanceAccountingProfileGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [checked, setChecked] = useState(false);
  const [profile, setProfile] = useState<CompanyProfile | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await systemApi.getCompanyProfile();
      setProfile(res.data.profile);
    } catch {
      // Allow rendering if offline or unauthorized to view profile so page handles auth normally
      setProfile(null);
    } finally {
      setChecked(true);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
    const onSaved = (ev: Event) => {
      const savedProf = (ev as CustomEvent<{ profile?: CompanyProfile }>).detail?.profile;
      if (savedProf) {
        setProfile(savedProf);
        setChecked(true);
      } else {
        void loadStatus();
      }
    };
    window.addEventListener(ACCOUNTING_PROFILE_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(ACCOUNTING_PROFILE_SAVED_EVENT, onSaved);
  }, [loadStatus]);

  if (!checked) {
    return (
      <div style={{ padding: 32, display: 'flex', justifyContent: 'center' }}>
        <Spin />
      </div>
    );
  }

  const incomplete = Boolean(profile && profile.accountingProfileComplete === false);
  const canEdit = user?.role === 'ADMIN' || Boolean(user?.delegatedPermissions?.settings?.edit);

  return (
    <>
      {children}
      <Modal
        open={incomplete}
        title="Thiết lập Hồ sơ kế toán trước khi dùng Tài chính"
        footer={null}
        closable={false}
        maskClosable={false}
        width={900}
        destroyOnClose
      >
        {canEdit ? (
          <AccountingProfileFormBody
            initialProfile={profile}
            submitLabel="Lưu và mở khóa phân hệ Tài chính"
            onSaved={(saved) => setProfile(saved)}
          />
        ) : (
          <div style={{ padding: '12px 14px', borderRadius: 6, background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#B91C1C', fontSize: 14 }}>
            Doanh nghiệp chưa khai báo đủ Hồ sơ kế toán (Loại hình pháp nhân, Chế độ kế toán, Phương pháp thuế GTGT). Vui lòng liên hệ Quản trị viên để thiết lập trước khi thao tác Tài chính.
          </div>
        )}
      </Modal>
    </>
  );
};
