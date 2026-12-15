import React, { useEffect, useMemo, useState } from 'react';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import { OverviewMetricDeck } from '../../components/OverviewMetricDeck';
import {
  PieChartOutlined,
  BarChartOutlined,
  DownloadOutlined,
  DollarOutlined,
  RiseOutlined,
  BellOutlined,
  FileProtectOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { Button, message } from '../../custom-ui';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { contractsApi, employeesApi, type ContractPayload, type EnterpriseEmployee } from '../../api/endpoints';

type DepartmentSummary = {
  name: string;
  count: number;
  percentage: number;
  color: string;
};

const DEPARTMENT_COLORS = ['#009688', '#0F766E', '#14B8A6', '#D97706', '#16A34A', '#DC2626', '#0EA5E9', '#64748B'];

const formatCurrencyCompact = (amount: number) => {
  if (amount >= 1_000_000_000) return `${(amount / 1_000_000_000).toFixed(2)} Tỷ VNĐ`;
  if (amount >= 1_000_000) return `${(amount / 1_000_000).toFixed(1)} Triệu VNĐ`;
  return `${(Number(amount) || 0).toLocaleString('vi-VN')} VNĐ`;
};

const parseDate = (value?: string) => {
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const diffDays = (from: Date, to: Date) => {
  const ms = to.getTime() - from.getTime();
  return Math.ceil(ms / (1000 * 60 * 60 * 24));
};

export const HROverviewModule: React.FC = () => {
  const [employees, setEmployees] = useState<EnterpriseEmployee[]>([]);
  const [contracts, setContracts] = useState<ContractPayload[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadDashboard = async () => {
      setLoading(true);
      try {
        const [employeeRes, contractRes] = await Promise.all([
          employeesApi.getAll(),
          contractsApi.getAll(),
        ]);

        const isSuperAdmin = (item: any) =>
          item?.role === 'ADMIN' ||
          item?.role === 'Super Admin';

        setEmployees((employeeRes.data.data || []).filter((item: any) => !isSuperAdmin(item)));
        setContracts(contractRes.data.data || []);
      } catch (error: any) {
        message.error(error?.response?.data?.message || 'Không thể tải dữ liệu tổng quan nhân sự.');
      } finally {
        setLoading(false);
      }
    };

    void loadDashboard();
  }, []);

  const today = useMemo(() => new Date(), []);

  const stats = useMemo(() => {
    const activeEmployees = employees.filter((employee) => employee.status !== 'Đã nghỉ việc');
    const totalEmployees = activeEmployees.length;
    const officialEmployees = activeEmployees.filter((employee) => employee.status === 'Chính thức').length;
    const probationEmployees = activeEmployees.filter((employee) => employee.status === 'Thử việc').length;
    const inactiveEmployees = employees.filter((employee) => employee.status === 'Đã nghỉ việc').length;
    const monthlyPayroll = activeEmployees.reduce((sum, employee) => sum + Number(employee.salaryBase || 0), 0);

    const currentMonth = today.getMonth();
    const currentYear = today.getFullYear();
    const newThisMonth = activeEmployees.filter((employee) => {
      const joinDate = parseDate(employee.joinDate);
      return joinDate && joinDate.getMonth() === currentMonth && joinDate.getFullYear() === currentYear;
    }).length;

    const departmentCounts = activeEmployees.reduce((map, employee) => {
      const key = (employee.department || 'Chưa phân bổ').trim() || 'Chưa phân bổ';
      map.set(key, (map.get(key) || 0) + 1);
      return map;
    }, new Map<string, number>());

    const deptDistribution: DepartmentSummary[] = Array.from(departmentCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count], index) => ({
        name,
        count,
        percentage: totalEmployees > 0 ? Math.round((count / totalEmployees) * 100) : 0,
        color: DEPARTMENT_COLORS[index % DEPARTMENT_COLORS.length],
      }));

    const soonExpiringContracts = contracts.filter((contract) => {
      const endDate = parseDate(contract.endDate);
      if (!endDate) return false;
      const daysLeft = diffDays(today, endDate);
      return daysLeft >= 0 && daysLeft <= 30;
    });

    const expiredContracts = contracts.filter((contract) => {
      const endDate = parseDate(contract.endDate);
      return endDate ? diffDays(today, endDate) < 0 : false;
    });

    const pendingSignContracts = contracts.filter((contract) => contract.status === 'Chờ ký' || contract.employeeSignStatus === 'Chưa ký' || contract.companySignStatus === 'Chưa ký');

    const alerts = [
      soonExpiringContracts.length > 0 ? `Có ${soonExpiringContracts.length} hợp đồng sắp hết hạn trong 30 ngày tới.` : null,
      probationEmployees > 0 ? `Có ${probationEmployees} nhân sự đang ở trạng thái thử việc cần theo dõi đánh giá.` : null,
      pendingSignContracts.length > 0 ? `Có ${pendingSignContracts.length} hợp đồng còn đang chờ ký hoặc chưa hoàn tất ký số.` : null,
      expiredContracts.length > 0 ? `Có ${expiredContracts.length} hợp đồng đã quá hạn cần rà soát và xử lý.` : null,
    ].filter(Boolean) as string[];

    return {
      totalEmployees,
      officialEmployees,
      probationEmployees,
      inactiveEmployees,
      monthlyPayroll,
      newThisMonth,
      deptDistribution,
      soonExpiringContracts: soonExpiringContracts.length,
      expiredContracts: expiredContracts.length,
      pendingSignContracts: pendingSignContracts.length,
      officialRate: totalEmployees > 0 ? (officialEmployees / totalEmployees) * 100 : 0,
      alerts,
    };
  }, [contracts, employees, today]);

  return (
    <div className="kiyovn-overview-page">
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="hr" /></div>
      <OverviewMetricDeck domain="hr_payroll" title="Tổng quan nhân sự, tiền lương và BHXH" />
      <div className="kiyovn-overview-header">
        <div>
          <h1 className="kiyovn-overview-title">Tổng quan nhân sự</h1>
          <div className="kiyovn-overview-subtitle">Thống kê quy mô nhân sự, quỹ lương cơ bản và tình trạng hợp đồng lao động.</div>
        </div>
        <ExportMenuButton
          label="Xuất"
          fileName="Tong_quan_nhan_su"
          title="Tổng quan nhân sự doanh nghiệp"
          getMatrix={() => ({
            headers: ['Chỉ tiêu nhân sự', 'Giá trị', 'Ghi chú'],
            rows: [
              ['Tổng nhân sự đang hoạt động', stats.totalEmployees, `${stats.newThisMonth} nhân sự mới trong tháng`],
              ['Nhân sự chính thức', stats.officialEmployees, `${stats.officialRate.toFixed(1)}% chính thức`],
              ['Nhân sự thử việc', stats.probationEmployees, ''],
              ['Quỹ lương cơ bản tháng (VND)', stats.monthlyPayroll, ''],
              ['Hợp đồng sắp hết hạn (30 ngày)', stats.soonExpiringContracts, ''],
              ['Hợp đồng chờ ký', stats.pendingSignContracts, ''],
            ],
          })}
        />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
        <div className="kiyovn-kpi-card">
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tổng nhân sự đang hoạt động</div>
          <div style={{ fontSize: 26, color: '#009688', marginTop: 2 }}>
            {stats.totalEmployees} nhân sự
          </div>
          <div style={{ fontSize: 12, color: '#16A34A', display: 'flex', alignItems: 'center', gap: 4 }}>
            <RiseOutlined /> {stats.newThisMonth} nhân sự vào làm trong tháng này
          </div>
        </div>

        <div className="kiyovn-kpi-card">
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Cơ cấu trạng thái nhân sự</div>
          <div style={{ fontSize: 26, color: 'var(--text-primary, #0F172A)', marginTop: 2 }}>
            {stats.officialEmployees} / {stats.totalEmployees}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
            {stats.officialRate.toFixed(1)}% chính thức - {stats.probationEmployees} thử việc
          </div>
        </div>

        <div className="kiyovn-kpi-card">
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Quỹ lương cơ bản / tháng</div>
          <div style={{ fontSize: 26, color: '#16A34A', marginTop: 2 }}>
            {formatCurrencyCompact(stats.monthlyPayroll)}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', display: 'flex', alignItems: 'center', gap: 4 }}>
            <DollarOutlined /> Tính từ hồ sơ nhân sự đang hoạt động
          </div>
        </div>

        <div className="kiyovn-kpi-card">
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tình trạng hợp đồng cần lưu ý</div>
          <div style={{ fontSize: 26, color: '#D97706', marginTop: 2 }}>
            {stats.soonExpiringContracts + stats.pendingSignContracts}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
            {stats.soonExpiringContracts} sắp hết hạn - {stats.pendingSignContracts} chờ ký
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
        <div className="kiyovn-panel-card">
          <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <PieChartOutlined style={{ color: '#009688' }} />
            Phân bổ nhân sự theo phòng ban
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {stats.deptDistribution.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Chưa có dữ liệu nhân sự để tổng hợp.</div>
            ) : (
              stats.deptDistribution.map((item) => (
                <div key={item.name}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4, gap: 12 }}>
                    <span style={{ color: 'var(--text-primary, #0F172A)' }}>{item.name}</span>
                    <span style={{ color: item.color, whiteSpace: 'nowrap' }}>{item.count} người ({item.percentage}%)</span>
                  </div>
                  <div style={{ background: 'var(--bg-subtle, #F1F5F9)', height: 8, borderRadius: 4, overflow: 'hidden' }}>
                    <div style={{ width: `${item.percentage}%`, background: item.color, height: '100%', borderRadius: 4 }} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="kiyovn-panel-card">
          <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <BarChartOutlined style={{ color: '#009688' }} />
            Chỉ số vận hành nhân sự
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6, gap: 12 }}>
                <span style={{ color: 'var(--text-primary, #0F172A)' }}>Nhân sự chính thức</span>
                <span style={{ color: 'var(--text-muted, #64748B)' }}>{stats.officialEmployees}/{stats.totalEmployees || 0}</span>
              </div>
              <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', background: 'var(--bg-subtle, #F1F5F9)' }}>
                <div style={{ width: `${stats.officialRate}%`, background: '#009688' }} title={`Chính thức: ${stats.officialRate.toFixed(1)}%`} />
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6, gap: 12 }}>
                <span style={{ color: 'var(--text-primary, #0F172A)' }}>Nhân sự đã nghỉ việc</span>
                <span style={{ color: '#DC2626' }}>{stats.inactiveEmployees} hồ sơ</span>
              </div>
              <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', background: 'var(--bg-subtle, #F1F5F9)' }}>
                <div
                  style={{
                    width: `${employees.length > 0 ? (stats.inactiveEmployees / employees.length) * 100 : 0}%`,
                    background: '#DC2626',
                  }}
                  title={`Đã nghỉ việc: ${stats.inactiveEmployees}`}
                />
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border-color, #E2E8F0)', paddingTop: 12 }}>
              <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                <BellOutlined style={{ color: '#D97706' }} />
                Cảnh báo nhân sự cần xử lý
              </div>
              {stats.alerts.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', lineHeight: 1.6 }}>
                  Chưa phát hiện cảnh báo vận hành từ dữ liệu nhân sự và hợp đồng hiện có.
                </div>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: 'var(--text-secondary, #475569)', lineHeight: 1.6 }}>
                  {stats.alerts.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
              <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <FileProtectOutlined style={{ color: '#D97706' }} />
                  Hợp đồng quá hạn
                </div>
                <div style={{ fontSize: 22, color: '#D97706' }}>{stats.expiredContracts}</div>
              </div>
              <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <TeamOutlined style={{ color: '#009688' }} />
                  Hợp đồng chờ ký
                </div>
                <div style={{ fontSize: 22, color: '#009688' }}>{stats.pendingSignContracts}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {loading && (
        <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
          Đang đồng bộ dữ liệu tổng quan nhân sự...
        </div>
      )}
    </div>
  );
};
