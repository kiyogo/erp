import { HrConnections } from '../hr/HrConnections';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  CalendarOutlined,
  FileTextOutlined,
  InfoCircleOutlined,
  MedicineBoxOutlined,
  SafetyCertificateOutlined,
  SwapOutlined,
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  UserOutlined,
  DollarOutlined,
  CloudSyncOutlined,
  AuditOutlined,
  EyeOutlined,
  EditOutlined,
  PrinterOutlined,
  IdcardOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Card, Button, Input, Select, Tag, Modal, Form, message, Drawer, Progress, Alert } from '../../custom-ui';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import { exportRecordToPdf, exportRowsToXlsx } from '../../utils/fileExporter';
import { contributionReview } from './contributionReview';
import { financeCashApi, contractsApi, employeesApi, type ContractPayload, type EnterpriseEmployee } from '../../api/endpoints';
import { dataService, type PayrollRecord } from '../../services/dataService';
import { EmployeeSelect } from '../hr/EmployeeSelect';
import { useDomainEventInvalidation } from '../../services/domainEvents';

export interface InsuranceLaborItem {
  key: string;
  empCode: string;
  fullName: string;
  dept: string;
  position: string;
  socialInsNumber: string;
  healthInsNumber: string;
  salaryBase: number;


  hospitalClinic: string;
  startDate: string;
  status: 'Chưa xác minh' | 'Đang tham gia' | 'Nghỉ thai sản' | 'Tạm hoãn' | 'Đã báo giảm';
}

export interface InsuranceAdjustmentItem {
  key: string;
  d02Code: string;
  empName: string;
  empCode: string;
  adjustType: 'Báo tăng mới' | 'Báo giảm hẳn' | 'Điều chỉnh tăng lương' | 'Nghỉ thai sản' | 'Nghỉ ốm dài ngày';
  oldSalary: number;
  newSalary: number;
  effectiveMonth: string;
  filingDate: string;
  vssSubmissionStatus: 'BHXH đã duyệt' | 'Đã nộp qua Cổng eBH' | 'Chờ nộp' | 'Yêu cầu giải trình';
}

export interface InsuranceRegimeItem {
  key: string;
  claimCode: string;
  empName: string;
  regimeType: 'Ốm đau ngắn ngày' | 'Thai sản khi sinh con' | 'Thai sản (6 tháng)' | 'Dưỡng sức sau sinh' | 'Khám thai định kỳ' | 'Tai nạn lao động';
  leaveDays: number;
  calculatedAmount: number;
  bankAccount: string;
  approvalStatus: 'Đã giải ngân' | 'BHXH duyệt chi' | 'Đang thẩm định';
  settlementDate: string;
}

export type ContributionSummary = ReturnType<typeof contributionReview>['summaries'][number];
const moneyLabel = (n?:number|null) => n == null ? 'Chưa đủ dữ liệu' : n.toLocaleString('vi-VN') + ' ₫';

const insuranceFormRow: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 270px), 1fr))', gap: 14 };

const INITIAL_LABOR: InsuranceLaborItem[] = [];

const INITIAL_ADJUSTMENTS: InsuranceAdjustmentItem[] = [];

const INITIAL_REGIMES: InsuranceRegimeItem[] = [];

const TODAY = new Date().toLocaleDateString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
const INSURANCE_PAGE_IDS = [
  'overview',
  'labor',
  'adjustments',
  'regimes',
  'card',
  'voluntary',
  'contributions',
  'expenses',
] as const;

type InsurancePageId = (typeof INSURANCE_PAGE_IDS)[number];

const isInsurancePageId = (value: string): value is InsurancePageId =>
  INSURANCE_PAGE_IDS.includes(value as InsurancePageId);

export const InsuranceModule: React.FC<{ embeddedPage?: InsurancePageId }> = ({embeddedPage}) => {
  const [receipts, setReceipts] = useState<Map<string, string>>(new Map());
  const [revision, setRevision] = useState(0);
  const [loadState, setLoadState] = useState<'loading'|'ready'|'failed'>('loading');
  const [cashIssue,setCashIssue] = useState('');
  const location = useLocation();
  const rawPath = location.pathname.replace(/^\/admin/, '');
  const requestedPage = embeddedPage || rawPath.split('/')[2] || 'overview';
  const activePage: InsurancePageId = isInsurancePageId(requestedPage) ? requestedPage : 'overview';

  // States
  const [laborList, setLaborList] = useState<InsuranceLaborItem[]>(INITIAL_LABOR);
  const [adjustments, setAdjustments] = useState<InsuranceAdjustmentItem[]>(INITIAL_ADJUSTMENTS);
  const [regimes, setRegimes] = useState<InsuranceRegimeItem[]>(INITIAL_REGIMES);
  const [contributions, setContributions] = useState<ContributionSummary[]>([]);
  const [employees, setEmployees] = useState<EnterpriseEmployee[]>([]);
  const [contracts, setContracts] = useState<ContractPayload[]>([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalType, setModalType] = useState<'adjust' | 'regime'>('adjust');
  const [form] = Form.useForm();
  const [regimeType, setRegimeType] = useState('');
  const [adjustType, setAdjustType] = useState('');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedLabor, setSelectedLabor] = useState<InsuranceLaborItem | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useDomainEventInvalidation(['payroll.disbursed', 'recruitment.transferred_to_employee'], () => {
    setReloadTick((t) => t + 1);
  });

  useEffect(() => {
    let active = true;
    const loadInsuranceData = async () => {
      void reloadTick;
      setReceipts(new Map());
      setLoadState('loading');
      try {
        const [employeeRes, contractRes, payrollRows, cash, adjustmentRows, regimeRows] = await Promise.all([
          employeesApi.getAll(),
          contractsApi.getAll(),
          dataService.refreshGenericData('payroll'),
          activePage !== 'overview' && activePage !== 'contributions' ? [] : financeCashApi.getAll().then(r=>Array.isArray(r.data?.data)?r.data.data:null).catch(()=>null),
          dataService.refreshGenericData('insurance_adjustments'),
          dataService.refreshGenericData('insurance_regimes'),
        ]);

        if (!active) return;
        for (const result of [employeeRes,contractRes]) {
          if (!Array.isArray(result.data?.data)) throw new Error('Dữ liệu hồ sơ chưa đầy đủ.');
        }
        const employeeRows = employeeRes.data.data || [];
        const contractRows = contractRes.data.data || [];


        setEmployees(employeeRows);
        setContracts(contractRows);

        const mappedLabor = employeeRows
          .filter((item) => item.status !== 'Đã nghỉ việc')
          .map((item) => {

            const details = (item.details || {}) as Record<string,unknown>;
            const field = (key:string) => String(item[key] || details[key] || '').trim();
            const confirmed = field('socialInsuranceStatus');
            return {
              key: item.key || item.id,
              empCode: item.employeeCode || item.code,
              fullName: item.name || item.fullName,
              dept: item.department || 'Chưa phân bổ',
              position: item.position || '',
              socialInsNumber: field('socialInsuranceNumber') || field('bhxhBookNumber') || field('bhxhCode'),
              healthInsNumber: field('bhytNumber'),
              salaryBase: Number(item.salaryBase || 0),
              hospitalClinic: field('kcbHospital'),
              startDate: field('insJoinDate'),
              status: ['Đang tham gia','Nghỉ thai sản','Tạm hoãn','Đã báo giảm'].includes(confirmed)
                ? confirmed as InsuranceLaborItem['status'] : 'Chưa xác minh',
            } satisfies InsuranceLaborItem;
          });

        setLaborList(mappedLabor);

        const review = contributionReview(payrollRows, cash);
        setCashIssue(cash === null ? 'Chưa đọc được phiếu chi bảo hiểm. Không thể xác định số đã chi.'
          : review.unmatched.length ? 'Phiếu chi chưa xác định được kỳ: ' + review.unmatched.join(', ') : '');
        setAdjustments(adjustmentRows);
        setRegimes(regimeRows);
        setContributions(review.summaries);
        setLoadState('ready');
      } catch (error: any) {
        if (active) setLoadState('failed');
      }
    };
    void loadInsuranceData();
    return () => { active = false; };
  }, [revision, activePage, reloadTick]);

  const totalHeadcount = laborList.length;
  const currentContribution = contributions[0];
  const currentMonthPayable = currentContribution?.totalPayable;
  const pendingClaimsCount = regimes.filter((r) => r.approvalStatus !== 'Đã giải ngân').length;
  const hasContributionData = contributions.length > 0;
  const hasInsuranceData = laborList.length > 0 || contracts.length > 0 || contributions.length > 0 || regimes.length > 0;
  const activeInsuranceContracts = useMemo(
    () => contracts.filter((item) => item.insuranceType && item.status === 'Còn hiệu lực').length,
    [contracts],
  );
  const employeesMissingInsurance = useMemo(
    () => laborList.filter((item) => !item.salaryBase).length,
    [laborList],
  );

  const handleOpenAddAdjust = () => {
    setAdjustType('');
    setModalType('adjust');
    form.resetFields();
    setModalOpen(true);
  };

  const handleOpenAddRegime = () => {
    setRegimeType('');
    setModalType('regime');
    form.resetFields();
    setModalOpen(true);
  };

  const [savingModal, setSavingModal] = useState(false);

  const handleSaveModal = async (values: any) => {
    if (savingModal) return;
    setSavingModal(true);
    try {
      if (modalType === 'adjust') {
        const newSalary = Number(values.newSalary);
        if (!Number.isFinite(newSalary) || newSalary < 0 || (newSalary === 0 && values.adjustType !== 'Báo giảm hẳn')) throw new Error('Nhập mức lương đóng mới lớn hơn 0.');
        // Biên nhận của đối tác được theo dõi riêng qua HrConnections.
        const saved = await dataService.createGenericRecord('insurance_adjustments', {
          ...values, oldSalary: Number(values.oldSalary) || 0, newSalary,
        });
        ((saved.legalWarnings || []) as string[]).forEach((warning) => message.warning(warning, 8));
        setAdjustments((current) => [saved, ...current.filter((item) => item.key !== saved.key)]);
        message.success(`Đã lập hồ sơ D02-LT ${values.d02Code} (${saved.empName}). Hồ sơ đang chờ nộp cơ quan BHXH.`);
      } else {
        const leaveDays = Number(values.leaveDays);
        const calculatedAmount = Number(values.calculatedAmount);
        if (!Number.isFinite(leaveDays) || leaveDays <= 0) throw new Error('Nhập số ngày nghỉ hưởng trợ cấp lớn hơn 0.');
        if (!Number.isFinite(calculatedAmount) || calculatedAmount < 0) throw new Error('Nhập số tiền đề nghị chi trả hợp lệ.');
        const saved = await dataService.createGenericRecord('insurance_regimes', {
          ...values, leaveDays, calculatedAmount,
        });
        setRegimes((current) => [saved, ...current.filter((item) => item.key !== saved.key)]);
        message.success(`Đã lưu hồ sơ nội bộ ${values.claimCode}. Chưa ký nộp BHXH.`);
      }
      setModalOpen(false);
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || 'Không lưu được hồ sơ.');
    } finally {
      setSavingModal(false);
    }
  };

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="insurance" /></div>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 14 }}>
        <Button disabled={loadState === 'loading'} onClick={() => setRevision(n => n + 1)}>Làm mới dữ liệu</Button>
        {activePage === 'adjustments' && <Button type="primary" disabled={loadState !== 'ready'} onClick={handleOpenAddAdjust}>Lập hồ sơ tăng giảm</Button>}
        {activePage === 'regimes' && <Button type="primary" disabled={loadState !== 'ready'} onClick={handleOpenAddRegime}>Lập hồ sơ chế độ</Button>}
      </div>
      {loadState==='loading' && <p role="status">Đang đối chiếu hồ sơ…</p>}
      {loadState==='failed' && <p role="alert">Chưa tải đủ hồ sơ nhân sự, lương hoặc bảo hiểm. Hãy thử lại.</p>}
      {loadState==='ready' && <>
      {['adjustments','regimes'].includes(activePage) && <div>Chọn Kết nối BHXH và biên nhận, sau đó Kiểm tra đầu nối để đối chiếu với đối tác. Kết quả này không tự xác nhận giải ngân.</div>}
      {['overview','adjustments','regimes'].includes(activePage) && <HrConnections onReceipts={setReceipts} filings={[
        ...adjustments.filter(a=>a.vssSubmissionStatus==='Chờ nộp').map(a=>({scope:'D02' as const,code:a.d02Code,ref:a.key})),
        ...regimes.filter(r=>r.approvalStatus==='Đang thẩm định').map(r=>({scope:'HSB' as const,code:r.claimCode,ref:r.key}))
      ]}/>}
      {cashIssue && <p role="alert">{cashIssue}</p>}
      {/* /admin/insurance/overview */}
      {activePage === 'overview' && (
        <div className="kiyovn-overview-page" style={{ padding: 0 }}>
          <div className="kiyovn-overview-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h1 className="kiyovn-overview-title">Tổng quan bảo hiểm xã hội</h1>
              <HelpGuideButton guideKey="insurance" />
            </div>
            <div className="kiyovn-overview-actions">
              <Button
                icon={<DownloadOutlined />}
                onClick={() => {
                  if (!contributions.length) {
                    message.warning('Không có kỳ đóng để xuất.');
                    return;
                  }
                  const count = exportRowsToXlsx(
                    'Tong_hop_dong_BHXH',
                    [
                      { title: 'Kỳ', dataIndex: 'period' },
                      { title: 'Số lao động', dataIndex: 'headcount' },
                      { title: 'Quỹ lương đóng', dataIndex: 'totalSalaryFund' },
                      { title: 'BHXH', dataIndex: 'socialInsAmt' },
                      { title: 'BHYT', dataIndex: 'healthInsAmt' },
                      { title: 'BHTN', dataIndex: 'unempInsAmt' },
                      { title: 'Tổng phải nộp', dataIndex: 'totalPayable' },
                      { title: 'Phiếu chi đã hoàn thành', dataIndex: 'paidAmount' },
                      { title: 'Chênh thiếu', dataIndex: 'balanceOwed' },
                      { title: 'Chênh vượt', dataIndex: 'surplus' },
                      { title: 'Phần người lao động', dataIndex: 'employeePart' },
                      { title: 'Phần doanh nghiệp', dataIndex: 'employerPart' },
                      { title: 'Tình trạng nội bộ', dataIndex: 'state' },
                      { title: 'Phiếu chi', dataIndex: 'codes' },
                      { title: 'Phiếu cần kiểm tra', dataIndex: 'invalid' },
                      { title: 'Đối soát', dataIndex: 'c12Status' },
                    ],
                    contributions
                  );
                  message.success(`Đã xuất ${count} kỳ đóng ra tệp Excel.`);
                }}
                disabled={!hasContributionData}
              >
                Xuất bảng đối chiếu nội bộ
              </Button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
            <div className="kiyovn-kpi-card">
              <div className="kiyovn-kpi-label">Nhân sự đang làm việc</div>
              <div className="kiyovn-kpi-value" style={{ color: '#009688' }}>
                {totalHeadcount} nhân sự
              </div>
              <div className="kiyovn-kpi-sub">{activeInsuranceContracts} hợp đồng còn hiệu lực có khai báo loại bảo hiểm</div>
            </div>

            <div className="kiyovn-kpi-card">
              <div className="kiyovn-kpi-label">Tổng trích theo kỳ gần nhất</div>
              <div className="kiyovn-kpi-value" style={{ color: 'var(--text-primary, #0F172A)' }}>
                {moneyLabel(currentMonthPayable)}
              </div>
              <div className="kiyovn-kpi-sub">
                {hasContributionData
                  ? `${currentContribution?.period} - ${currentContribution?.state}`
                  : 'Chưa có dữ liệu bảng lương để tính kỳ đóng bảo hiểm'}
              </div>
            </div>

            <div className="kiyovn-kpi-card">
              <div className="kiyovn-kpi-label">Hồ sơ hưởng chế độ đang xử lý</div>
              <div className="kiyovn-kpi-value" style={{ color: '#D97706' }}>
                {pendingClaimsCount} hồ sơ
              </div>
              <div className="kiyovn-kpi-sub">Các hồ sơ chế độ đang có trong dữ liệu hiện tại</div>
            </div>

            <div className="kiyovn-kpi-card">
              <div className="kiyovn-kpi-label">Đối soát Thông báo Mẫu C12-TS</div>
              <div className="kiyovn-kpi-value" style={{ color: '#16A34A' }}>
                {currentContribution?.c12Status || 'Chưa có dữ liệu'}
              </div>
              <div className="kiyovn-kpi-sub">{employeesMissingInsurance} nhân sự chưa có mức lương đóng hoặc dữ liệu chưa đủ để chốt đối soát</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: 14 }}>
            <div className="kiyovn-panel-card">
              <div className="kiyovn-panel-header">
                <h3 className="kiyovn-panel-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <SafetyCertificateOutlined style={{ color: '#009688' }} />
                  <span>Cơ cấu số phải nộp - {currentContribution?.period || "Chưa có kỳ"}</span>
                </h3>
              </div>

              {[
                {label:'BHXH',amount:currentContribution?.socialInsAmt},
                {label:'BHYT',amount:currentContribution?.healthInsAmt},
                {label:'BHTN',amount:currentContribution?.unempInsAmt}
              ].map(({label,amount})=><div key={label} style={{marginBottom:12}}>
                <div>{label} - {moneyLabel(amount)}</div>
                {amount!=null && !!currentMonthPayable && <Progress percent={Math.round(amount/currentMonthPayable*1000)/10} strokeColor="#009688" size="small"/>}
              </div>)}
              <p>Đã ghi phiếu chi: {moneyLabel(currentContribution?.paidAmount)}</p>
              <p>{currentContribution?.state ? `${currentContribution.state} - Chưa xác minh C12` : 'Chưa xác minh đối chiếu C12'}</p>
              <div style={{ marginTop: 14, padding: 12, background: 'var(--color-accent-soft, #E0F2F1)', borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)', fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>
                {hasInsuranceData
                  ? 'Tổng quan đang phản ánh dữ liệu hiện có từ hồ sơ nhân sự, hợp đồng và bảng lương đã phát sinh.'
                  : 'Chưa có dữ liệu bảo hiểm để hiển thị tổng quan. Khi phát sinh hồ sơ nhân sự, hợp đồng và bảng lương, hệ thống sẽ tự tổng hợp tại đây.'}
              </div>
            </div>

            <div className="kiyovn-panel-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <div className="kiyovn-panel-header">
                  <h3 className="kiyovn-panel-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <AuditOutlined style={{ color: '#009688' }} />
                    <span>Lịch trình đối soát và nộp BHXH</span>
                  </h3>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ padding: '10px 12px', background: 'var(--bg-subtle, #F8FAFC)', borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)', fontSize: 13 }}>
                    <div style={{ color: 'var(--text-secondary, #475569)' }}>Kỳ đang theo dõi</div>
                    <div style={{ color: '#DC2626', marginTop: 4 }}>{currentContribution?.period || 'Chưa xác định kỳ'} tính đến ngày {TODAY}</div>
                  </div>

                  <div style={{ padding: '10px 12px', background: 'var(--bg-subtle, #F8FAFC)', borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)', fontSize: 13 }}>
                    <div style={{ color: 'var(--text-secondary, #475569)' }}>Hồ sơ tăng giảm đang có</div>
                    <div style={{ color: '#009688', marginTop: 4 }}>{adjustments.length} bản ghi điều chỉnh</div>
                  </div>

                  <div style={{ padding: '10px 12px', background: 'var(--bg-subtle, #F8FAFC)', borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)', fontSize: 13 }}>
                    <div style={{ color: 'var(--text-secondary, #475569)' }}>Chi phí BHXH còn chờ đối soát</div>
                    <div style={{ color: '#16A34A', marginTop: 4 }}>{moneyLabel(currentContribution?.balanceOwed)}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* /admin/insurance/labor */}
      {activePage === 'labor' && (
        <div className="transparent-table-card">
          <KTable
            dataSource={laborList}
            columns={[
              {
                title: 'Mã NV và Họ tên',
                key: 'name',
                width: 210,
                render: (_: any, r: InsuranceLaborItem) => (
                  <div>
                    <span style={{ color: 'var(--text-primary, #0F172A)', fontSize: 13.5 }}>{r.fullName}</span>
                    <div style={{ fontSize: 11.5, color: '#009688' }}>{r.empCode} - {r.dept}</div>
                  </div>
                ),
              },
              {
                title: 'Số Sổ BHXH và Mã BHYT',
                key: 'insNumber',
                width: 200,
                render: (_: any, r: InsuranceLaborItem) => (
                  <div style={{ fontSize: 12 }}>
                    <div>
                      Sổ: <span style={{ color: '#009688' }}>{r.socialInsNumber}</span>
                    </div>
                    <div style={{ color: 'var(--text-muted, #64748B)', marginTop: 2 }}>BHYT: {r.healthInsNumber}</div>
                  </div>
                ),
              },
              {
                title: 'Mức lương đóng BHXH',
                dataIndex: 'salaryBase',
                key: 'salaryBase',
                width: 170,
                render: (sal: number) => (
                  <span style={{ fontWeight: 400, color: '#16A34A', fontSize: 13 }}>
                    {(Number(sal) || 0).toLocaleString('vi-VN')} ₫
                  </span>
                ),
              },
              {
                title: 'Cơ sở KCB Ban đầu',
                dataIndex: 'hospitalClinic',
                key: 'hospitalClinic',
                render: (h: string) => <span style={{ fontSize: 12, color: 'var(--text-secondary, #475569)' }}>{h}</span>,
              },
              {
                title: 'Ngày bắt đầu',
                dataIndex: 'startDate',
                key: 'startDate',
                width: 120,
                render: (d: string) => <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{d}</span>,
              },
              {
                title: 'Trạng thái',
                dataIndex: 'status',
                key: 'status',
                width: 140,
                render: (st: string) => {
                  let col = 'success';
                  if (st === 'Nghỉ thai sản') col = 'purple';
                  if (st === 'Tạm hoãn') col = 'warning';
                  if (st === 'Đã báo giảm') col = 'default';
                  return <Tag color={col}>{st}</Tag>;
                },
              },
              {
                title: 'Thao tác',
                key: 'actions',
                width: 100,
                render: (_: any, r: InsuranceLaborItem) => (
                  <Button
                    icon={<EyeOutlined />}
                    onClick={() => {
                      setSelectedLabor(r);
                      setDrawerOpen(true);
                    }}
                  >
                    Hồ sơ
                  </Button>
                ),
              },
            ]}
            pagination={{ pageSize: 8 }}
          />
        </div>
      )}

      {/* /admin/insurance/adjustments */}
      {activePage === 'adjustments' && (
        <div className="transparent-table-card">
          <KTable
            dataSource={adjustments}
            columns={[
              {
                title: 'Mã hồ sơ D02-LT',
                dataIndex: 'd02Code',
                key: 'd02Code',
                width: 170,
                render: (c: string) => (
                  <span style={{ fontWeight: 400, color: '#009688', fontFamily: 'monospace' }}>
                    {c}
                  </span>
                ),
              },
              {
                title: 'Nhân viên và Mã',
                key: 'emp',
                width: 200,
                render: (_: any, r: InsuranceAdjustmentItem) => (
                  <div>
                    <span style={{ color: 'var(--text-primary, #0F172A)', fontSize: 13.5 }}>{r.empName}</span>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>{r.empCode}</div>
                  </div>
                ),
              },
              {
                title: 'Loại nghiệp vụ điều chỉnh',
                dataIndex: 'adjustType',
                key: 'adjustType',
                width: 200,
                render: (t: string) => {
                  let color = 'blue';
                  if (t === 'Báo tăng mới') color = 'green';
                  if (t === 'Báo giảm hẳn') color = 'red';
                  if (t === 'Nghỉ thai sản') color = 'purple';
                  return <Tag color={color}>{t}</Tag>;
                },
              },
              {
                title: 'Mức lương Cũ ➔ Mới',
                key: 'salary',
                width: 220,
                render: (_: any, r: InsuranceAdjustmentItem) => (
                  <div style={{ fontSize: 12 }}>
                    <span>{(Number(r.oldSalary) || 0).toLocaleString('vi-VN')} ₫</span>
                    <span style={{ color: '#009688', fontWeight: 400, margin: '0 6px' }}>➔</span>
                    <span style={{ color: '#16A34A' }}>{(Number(r.newSalary) || 0).toLocaleString('vi-VN')} ₫</span>
                  </div>
                ),
              },
              {
                title: 'Kỳ áp dụng và Ngày nộp',
                key: 'time',
                width: 180,
                render: (_: any, r: InsuranceAdjustmentItem) => (
                  <div style={{ fontSize: 12 }}>
                    <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{r.effectiveMonth}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)' }}>Ngày nộp: {r.filingDate || 'Chưa ghi nhận'}</div>
                  </div>
                ),
              },
              {
                title: 'Trạng thái hồ sơ và biên nhận',
                dataIndex: 'vssSubmissionStatus',
                key: 'vssSubmissionStatus',
                width: 170,
                render: (st: string, row: InsuranceAdjustmentItem) => {
                  const receipt = receipts.get(JSON.stringify(['D02', row.key, row.d02Code]));
                  if (receipt) return <span>{receipt}</span>;
                  let color = 'processing';
                  if (st === 'BHXH đã duyệt') color = 'success';
                  if (st === 'Yêu cầu giải trình') color = 'error';
                  return <Tag color={color}>{st}</Tag>;
                },
              },
            ]}
            pagination={{ pageSize: 8 }}
          />
        </div>
      )}

      {/* /admin/insurance/regimes */}
      {activePage === 'regimes' && (
        <div className="transparent-table-card">
          <KTable
            dataSource={regimes}
            columns={[
              {
                title: 'Mã hồ sơ chế độ',
                dataIndex: 'claimCode',
                key: 'claimCode',
                width: 140,
                render: (c: string) => <span style={{ color: '#009688' }}>{c}</span>,
              },
              {
                title: 'Họ tên người hưởng',
                dataIndex: 'empName',
                key: 'empName',
                width: 180,
                render: (n: string) => <span style={{ color: 'var(--text-primary, #0F172A)' }}>{n}</span>,
              },
              {
                title: 'Loại chế độ trợ cấp',
                dataIndex: 'regimeType',
                key: 'regimeType',
                width: 200,
                render: (t: string) => {
                  let col = 'blue';
                  if (t.includes('Thai sản')) col = 'purple';
                  if (t.includes('Ốm đau')) col = 'orange';
                  return <Tag color={col}>{t}</Tag>;
                },
              },
              {
                title: 'Ngày bắt đầu', dataIndex: 'startDate', key: 'startDate', width: 125,
              },
              {
                title: 'Số ngày đề nghị',
                dataIndex: 'leaveDays',
                key: 'leaveDays',
                width: 140,
                render: (days: number) => <span>{days} ngày</span>,
              },
              {
                title: 'Số tiền đề nghị',
                dataIndex: 'calculatedAmount',
                key: 'calculatedAmount',
                width: 170,
                render: (amt: number) => (
                  <span style={{ fontWeight: 400, color: '#16A34A', fontSize: 13.5 }}>
                    {(Number(amt) || 0).toLocaleString('vi-VN')} ₫
                  </span>
                ),
              },
              {
                title: 'Tài khoản nhận trợ cấp',
                dataIndex: 'bankAccount',
                key: 'bankAccount',
                render: (acc: string) => <span style={{ fontSize: 12, color: 'var(--text-secondary, #475569)' }}>{acc}</span>,
              },
              {
                title: 'Tình trạng giải quyết',
                dataIndex: 'approvalStatus',
                key: 'approvalStatus',
                width: 160,
                render: (st: string, row: InsuranceRegimeItem) => {
                  const receipt = receipts.get(JSON.stringify(['HSB', row.key, row.claimCode]));
                  const color = st === 'Đã giải ngân' || st === 'BHXH duyệt chi' ? 'success' : 'processing';
                  return <div><Tag color={color}>{st === 'Đang thẩm định' ? 'Đang xử lý nội bộ' : st}</Tag>{receipt && <div>{receipt}</div>}</div>;
                },
              },
            ]}
            pagination={{ pageSize: 8 }}
          />
        </div>
      )}

      {/* /admin/insurance/contributions */}
      {activePage === 'contributions' && (
        <div className="transparent-table-card">
          <KTable
            dataSource={contributions}
            columns={[
              {
                title: 'Kỳ đối soát',
                dataIndex: 'period',
                key: 'period',
                width: 150,
                render: (p: string) => <span style={{ color: '#009688', fontSize: 13.5 }}>{p}</span>,
              },
              {
                title: 'Lao động',
                dataIndex: 'headcount',
                key: 'headcount',
                width: 110,
                render: (hc: number) => <span>{hc} người</span>,
              },
              {
                title: 'Đối chiếu nội bộ', dataIndex: 'state', key:'state', width:200,
                render: (v:string) => <Tag color={v==='Khớp nội bộ'?'success':'warning'}>{v}</Tag>,
              },
              ...([['totalPayable','Tổng trích'],['paidAmount','Đã ghi chi'],['balanceOwed','Chênh thiếu'],['surplus','Chênh vượt'],
                ['employeePart','Người lao động'],['employerPart','Doanh nghiệp'],['socialInsAmt','BHXH'],['healthInsAmt','BHYT'],
                ['unempInsAmt','BHTN'],['totalSalaryFund','Quỹ lương đóng']] as const)
                .map(([key,title])=>({key,title,dataIndex:key,width:165,render:moneyLabel})),
              {title:'Phiếu chi',dataIndex:'codes',key:'codes',width:160},
              {title:'Phiếu cần kiểm tra',dataIndex:'invalid',key:'invalid',width:170},
              {title:'Tình trạng C12',dataIndex:'c12Status',key:'c12Status',width:160},
            ]}
            pagination={false}
          />
        </div>
      )}

      {/* /admin/insurance/card */}
      {activePage === 'card' && (
        <div className="transparent-table-card">
          <div style={{ padding: '2px 0 16px' }}>
            <h1 style={{ margin: 0, fontSize: 20, color: 'var(--text-primary, #0F172A)' }}>Tra cứu thẻ BHYT</h1>
            <div style={{ marginTop: 4, color: 'var(--text-muted, #64748B)', fontSize: 13 }}>Tra cứu số sổ BHXH, mã thẻ BHYT và thông tin khám chữa bệnh ban đầu.</div>
          </div>
          <KTable
            dataSource={laborList}
            columns={[
              {
                title: 'Người lao động',
                key: 'employee',
                width: 220,
                render: (_: unknown, record: InsuranceLaborItem) => (
                  <div>
                    <span style={{ color: 'var(--text-primary, #0F172A)' }}>{record.fullName}</span>
                    <div style={{ marginTop: 2, color: 'var(--text-muted, #64748B)', fontSize: 12 }}>{record.empCode} - {record.dept}</div>
                  </div>
                ),
              },
              { title: 'Số sổ BHXH', dataIndex: 'socialInsNumber', key: 'socialInsNumber', width: 170, render: (value: string) => <span style={{ color: '#009688' }}>{value}</span> },
              { title: 'Mã thẻ BHYT', dataIndex: 'healthInsNumber', key: 'healthInsNumber', width: 210 },
              { title: 'Cơ sở KCB ban đầu', dataIndex: 'hospitalClinic', key: 'hospitalClinic' },
              {
                title: 'Trạng thái',
                dataIndex: 'status',
                key: 'status',
                width: 140,
                render: (value: string) => <Tag color={value === 'Đang tham gia' ? 'success' : 'processing'}>{value}</Tag>,
              },
              {
                title: 'Chi tiết',
                key: 'actions',
                width: 100,
                render: (_: unknown, record: InsuranceLaborItem) => (
                  <Button icon={<EyeOutlined />} onClick={() => { setSelectedLabor(record); setDrawerOpen(true); }}>Xem</Button>
                ),
              },
            ]}
            pagination={{ pageSize: 8 }}
          />
        </div>
      )}

      {/* /admin/insurance/voluntary */}
      {activePage === 'voluntary' && (
        <div className="transparent-table-card">
          <h1 style={{ margin: 0, fontSize: 20, marginBottom: 14, color: 'var(--text-primary, #0F172A)' }}>BHXH tự nguyện</h1>
          <KTable dataSource={contracts.filter(c=>c.status==='Còn hiệu lực' && /tự nguyện/iu.test(c.insuranceType || ''))}
            pagination={{pageSize:8}} columns={[
              {title:'Mã nhân viên',dataIndex:'employeeCode',key:'employeeCode'},
              {title:'Họ tên',dataIndex:'employeeName',key:'employeeName'},
              {title:'Loại bảo hiểm ghi trên hợp đồng',dataIndex:'insuranceType',key:'insuranceType'},
              {title:'Từ ngày',dataIndex:'startDate',key:'startDate'},
              {title:'Đến ngày',dataIndex:'endDate',key:'endDate'}
            ]}/>
        </div>
      )}

      {/* /admin/insurance/expenses */}
      {activePage === 'expenses' && (
        <div className="transparent-table-card">
          <div style={{ padding: '2px 0 16px' }}>
            <h1 style={{ margin: 0, fontSize: 20, color: 'var(--text-primary, #0F172A)' }}>Theo dõi chi BHXH</h1>
            <div style={{ marginTop: 4, color: 'var(--text-muted, #64748B)', fontSize: 13 }}>Theo dõi tiến độ chi trả theo các hồ sơ chế độ đã lập.</div>
          </div>
          <KTable
            dataSource={regimes}
            columns={[
              { title: 'Mã hồ sơ', dataIndex: 'claimCode', key: 'claimCode', width: 150, render: (value: string) => <span style={{ color: '#009688' }}>{value}</span> },
              { title: 'Người hưởng', dataIndex: 'empName', key: 'empName', width: 190, render: (value: string) => <span>{value}</span> },
              { title: 'Chế độ', dataIndex: 'regimeType', key: 'regimeType', width: 200, render: (value: string) => <Tag color="blue">{value}</Tag> },
              { title: 'Số tiền đề nghị', dataIndex: 'calculatedAmount', key: 'calculatedAmount', width: 180, render: (value: number) => <span style={{ color: '#16A34A' }}>{(Number(value) || 0).toLocaleString('vi-VN')} ₫</span> },
              { title: 'Ngày giải quyết', dataIndex: 'settlementDate', key: 'settlementDate', width: 150 },
              {
                title: 'Tình trạng',
                dataIndex: 'approvalStatus',
                key: 'approvalStatus',
                width: 150,
                render: (value: string) => <Tag color={value === 'Đã giải ngân' ? 'success' : 'processing'}>{value === 'Đang thẩm định' ? 'Đang xử lý nội bộ' : value}</Tag>,
              },
            ]}
            pagination={{ pageSize: 8 }}
          />
        </div>
      )}

      {/* MODAL: Thêm Tăng Giảm (D02-LT) / Chế Độ (01B-HSB) */}
      <Modal
        title={modalType === 'adjust' ? 'Lập hồ sơ tăng giảm lao động' : 'Lập hồ sơ đề nghị hưởng chế độ BHXH'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={780} style={{ maxWidth: '95vw' }}
      >
        <Form form={form} layout="vertical" onFinish={handleSaveModal} style={{ display: 'grid', gap: 14, marginTop: 14 }}>
          {modalType === 'adjust' ? (
            <>
              <div style={insuranceFormRow}>
                <Form.Item name="d02Code" label="Mã hồ sơ D02" rules={[{ required: true }]}>
                  <Input />
                </Form.Item>
                <Form.Item name="adjustType" label="Loại nghiệp vụ điều chỉnh" rules={[{ required: true }]}>
                  <Select onChange={setAdjustType}
                    options={[
                      { label: 'Báo tăng mới lao động', value: 'Báo tăng mới' },
                      { label: 'Báo giảm hẳn', value: 'Báo giảm hẳn' },
                      { label: 'Điều chỉnh tăng/giảm mức lương', value: 'Điều chỉnh tăng lương' },
                      { label: 'Nghỉ thai sản', value: 'Nghỉ thai sản' },
                      { label: 'Nghỉ ốm dài ngày', value: 'Nghỉ ốm dài ngày' },
                    ]}
                  />
                </Form.Item>
              </div>

              <div style={insuranceFormRow}>
                <Form.Item name="employeeId" label="Nhân viên" rules={[{ required: true }]}>
                  <EmployeeSelect valueKey="id" />
                </Form.Item>
                <Form.Item name="workRegion" label="Vùng lương tối thiểu nơi làm việc" rules={[{ required: true }]}>
                  <Select options={['I', 'II', 'III', 'IV'].map((value) => ({ value, label: `Vùng ${value}` }))} />
                </Form.Item>
              </div>

              <div style={insuranceFormRow}>
                <Form.Item name="oldSalary" label="Mức lương đóng cũ (VNĐ)">
                  <Input type="number" step={1} min={0} />
                </Form.Item>
                <Form.Item name="newSalary" label="Mức lương đóng mới (VNĐ)" rules={[{ required: true }]}>
                  <Input type="number" step={1} min={0} />
                </Form.Item>
              </div>

              <div style={insuranceFormRow}>
                <Form.Item name="effectiveMonth" label="Tháng áp dụng" rules={[{ required: true }]}>
                  <Input type="month" />
                </Form.Item>
                <Form.Item name="filingDate" label="Ngày nộp hồ sơ">
                  <Input type="date" />
                </Form.Item>
              </div>
              {adjustType === 'Báo tăng mới' && (
                <Form.Item name="participationDate" label="Ngày bắt đầu thuộc diện BHXH bắt buộc">
                  <Input type="date" />
                </Form.Item>
              )}
            </>
          ) : (
            <>
              <div style={insuranceFormRow}>
                <Form.Item name="claimCode" label="Mã hồ sơ chế độ" rules={[{ required: true }]}>
                  <Input />
                </Form.Item>
                <Form.Item name="regimeType" label="Loại chế độ hưởng" rules={[{ required: true }]}>
                  <Select onChange={setRegimeType}
                    options={[
                      { label: 'Ốm đau ngắn ngày', value: 'Ốm đau ngắn ngày' },
                      { label: 'Thai sản khi sinh con', value: 'Thai sản khi sinh con' },
                      { label: 'Dưỡng sức sau sinh', value: 'Dưỡng sức sau sinh' },
                      { label: 'Khám thai định kỳ', value: 'Khám thai định kỳ' },
                    ]}
                  />
                </Form.Item>
              </div>

              <div style={insuranceFormRow}>
                <Form.Item name="employeeId" label="Người hưởng" rules={[{ required: true }]}>
                  <EmployeeSelect valueKey="id" />
                </Form.Item>
                <Form.Item name="leaveDays" label="Số ngày nghỉ hưởng trợ cấp" rules={[{ required: true }]}>
                  <Input type="number" min={0.5} step={regimeType === 'Thai sản khi sinh con' || regimeType === 'Dưỡng sức sau sinh' ? 1 : 0.5} />
                </Form.Item>
              </div>

              <div style={insuranceFormRow}>
                <Form.Item name="startDate" label="Ngày bắt đầu nghỉ" rules={[{ required: true }]}>
                  <Input type="date" />
                </Form.Item>
                {regimeType === 'Thai sản khi sinh con' && (
                  <Form.Item name="birthDate" label="Ngày sinh con" rules={[{ required: true }]}>
                    <Input type="date" />
                  </Form.Item>
                )}
                {regimeType === 'Khám thai định kỳ' && (
                  <Form.Item name="visitNumber" label="Lần khám trong thai kỳ" rules={[{ required: true }]}>
                    <Input type="number" min={1} max={5} step={1} />
                  </Form.Item>
                )}
                {regimeType === 'Dưỡng sức sau sinh' && (
                  <Form.Item name="recoveryCase" label="Trường hợp dưỡng sức" rules={[{ required: true }]}>
                    <Select options={[
                      { value: 'multiple', label: 'Sinh một lần từ hai con' },
                      { value: 'surgery', label: 'Sinh một con phải phẫu thuật' },
                      { value: 'other', label: 'Trường hợp khác' },
                    ]} />
                  </Form.Item>
                )}
              </div>
              {regimeType === 'Thai sản khi sinh con' && (
                <div style={insuranceFormRow}>
                  <Form.Item name="childrenCount" label="Số con sinh lần này" rules={[{ required: true }]}>
                    <Input type="number" min={1} step={1} />
                  </Form.Item>
                  <Form.Item name="previousLivingChildren" label="Số con đẻ còn sống trước lần sinh này" rules={[{ required: true }]}>
                    <Input type="number" min={0} step={1} />
                  </Form.Item>
                </div>
              )}
              {regimeType === 'Ốm đau ngắn ngày' && (
                <>
                  <div style={insuranceFormRow}>
                    <Form.Item name="contributionMonths" label="Số tháng đã đóng BHXH bắt buộc" rules={[{ required: true }]}>
                      <Input type="number" min={0} step={1} />
                    </Form.Item>
                    <Form.Item name="workCondition" label="Điều kiện làm việc" rules={[{ required: true }]}>
                      <Select options={[
                        { value: 'normal', label: 'Bình thường' },
                        { value: 'special', label: 'Nghề hoặc địa bàn theo điểm b khoản 1 Điều 43' },
                      ]} />
                    </Form.Item>
                  </div>
                  <div>Kê ngày làm việc trong từng năm, trừ ngày nghỉ hằng tuần, lễ và Tết. Nhóm đặc thù gồm nghề nặng nhọc, độc hại, nguy hiểm theo danh mục hoặc vùng đặc biệt khó khăn.</div>
                </>
              )}
              {regimeType === 'Khám thai định kỳ' && <div>Đối chiếu các lần khám cùng thai kỳ. Mỗi lần không quá hai ngày làm việc.</div>}
              {regimeType === 'Dưỡng sức sau sinh' && <div>Kiểm tra thời hạn 30 ngày sau khi nghỉ thai sản. Tính ngày nghỉ liên tục, kể cả lễ, Tết và ngày nghỉ hằng tuần.</div>}
              <div style={insuranceFormRow}>
                <Form.Item name="calculatedAmount" label="Số tiền đề nghị BHXH chi trả (VNĐ)" rules={[{ required: true }]}>
                  <Input type="number" step={1} min={0} />
                </Form.Item>
                <Form.Item name="bankAccount" label="Số tài khoản ngân hàng nhận tiền" rules={[{ required: true }]}>
                  <Input placeholder="Số TK - Tên Ngân hàng" />
                </Form.Item>
              </div>
            </>
          )}

          <div>Lưu nội bộ chưa gửi tới cơ quan BHXH. Ký nộp và theo dõi kết quả tại Kết nối BHXH và biên nhận.</div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={savingModal} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Lưu hồ sơ nội bộ
            </Button>
          </div>
        </Form>
      </Modal>

      {/* DRAWER: Tra Cứu VssID & Sổ BHXH Cá Nhân */}
      <Drawer
        title="Hồ sơ bảo hiểm nội bộ"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={600}
      >
        {selectedLabor && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{selectedLabor.fullName}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{selectedLabor.empCode} - {selectedLabor.position}</div>
              </div>
              <Tag color="success">{selectedLabor.status}</Tag>
            </div>

            <div>
              <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <IdcardOutlined style={{ color: '#009688' }} /> Mã Số Định Danh Bảo Hiểm
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12.5 }}>
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Số sổ BHXH:</span>
                  <div style={{ fontWeight: 400, color: '#009688' }}>{selectedLabor.socialInsNumber}</div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Mã thẻ BHYT:</span>
                  <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{selectedLabor.healthInsNumber}</div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Mức lương trích đóng:</span>
                  <div style={{ fontWeight: 400, color: '#16A34A' }}>
                    {(Number(selectedLabor.salaryBase) || 0).toLocaleString('vi-VN')} ₫
                  </div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Ngày tham gia tại công ty:</span>
                  <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{selectedLabor.startDate}</div>
                </div>
              </div>
            </div>

            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginBottom: 6 }}>Cơ sở khám chữa bệnh ban đầu:</div>
              <div style={{ fontSize: 13, color: '#009688', fontWeight: 400 }}>{selectedLabor.hospitalClinic}</div>
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <Button
                icon={<PrinterOutlined />}
                onClick={() => exportRecordToPdf(`Tom_tat_BHXH_${selectedLabor.empCode}`, `TOM TAT THAM GIA BAO HIEM ${selectedLabor.empCode}`, [['Họ và tên', selectedLabor.fullName], ['Phòng ban', selectedLabor.dept], ['Chức danh', selectedLabor.position], ['Số sổ BHXH', selectedLabor.socialInsNumber], ['Số thẻ BHYT', selectedLabor.healthInsNumber], ['Mức lương đóng', selectedLabor.salaryBase], ['Nơi khám chữa bệnh', selectedLabor.hospitalClinic], ['Ngày tham gia', selectedLabor.startDate], ['Trạng thái', selectedLabor.status]])}
                style={{ flex: 1 }}
              >
                In tóm tắt nội bộ
              </Button>
              <Button
                type="primary"
                icon={<CloudSyncOutlined />}
                disabled title="Hệ thống chưa kết nối cổng VssID nên chưa tra cứu tự động được."
                style={{ backgroundColor: '#009688', borderColor: '#009688', flex: 1 }}
              >
                Tra cứu quá trình VssID
              </Button>
            </div>
          </div>
        )}
      </Drawer>
      </>}
    </div>
  );
};
