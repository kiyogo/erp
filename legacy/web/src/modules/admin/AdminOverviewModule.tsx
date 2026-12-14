import React, { useEffect, useMemo, useState } from 'react';
import {
  AuditOutlined,
  CheckCircleOutlined,
  CloudOutlined,
  DownloadOutlined,
  MailOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
  UsergroupAddOutlined,
} from '@ant-design/icons';
import { Button, Tag, message } from '../../custom-ui';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import {
  auditLogsApi,
  contractsApi,
  dashboardApi,
  documentsApi,
  filesApi,
  systemApi,
  type AuditLogEntry,
  type ContractPayload,
  type DashboardStatsData,
  type EnterpriseDocument,
  type StoredFileNode,
} from '../../api/endpoints';

// Ngày hôm nay theo giờ Việt Nam (trước đây viết cứng 2026-08-29).
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const formatMoney = (amount: number) => {
  if (amount >= 1_000_000_000) return `${(amount / 1_000_000_000).toFixed(2)} tỷ ₫`;
  if (amount >= 1_000_000) return `${(amount / 1_000_000).toFixed(1)} triệu ₫`;
  return `${amount.toLocaleString('vi-VN')} ₫`;
};

const formatSize = (bytes: number) => {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
};

export const AdminOverviewModule: React.FC = () => {
  const [stats, setStats] = useState<DashboardStatsData | null>(null);
  const [documents, setDocuments] = useState<EnterpriseDocument[]>([]);
  const [contracts, setContracts] = useState<ContractPayload[]>([]);
  const [files, setFiles] = useState<StoredFileNode[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [loading, setLoading] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [statsRes, documentsRes, contractsRes, filesRes, logsRes, emailRes] = await Promise.all([
        dashboardApi.getStats(),
        documentsApi.getAll(),
        contractsApi.getAll(),
        filesApi.list(),
        auditLogsApi.getAll(1, 20),
        systemApi.getEmailConfig(),
      ]);
      setStats(statsRes.data);
      setDocuments(documentsRes.data.data || []);
      setContracts(contractsRes.data.data || []);
      setFiles(filesRes.data.data || []);
      setLogs(logsRes.data.data || []);
      setEmailConfigured(Boolean(emailRes.data.config?.configured));
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể tải tổng quan quản trị.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const totalFileBytes = files.reduce((sum, item) => sum + Number(item.sizeBytes || 0), 0);
  const pendingContracts = contracts.filter((item) => item.status === 'Chờ ký' || item.status === 'Chờ duyệt').length;
  const signedContracts = contracts.filter((item) => item.companySignStatus === 'Đã ký' || item.employeeSignStatus === 'Đã ký').length;
  const sensitiveLogs = logs.filter((item) => /xóa|delete|update|replace_collection/i.test(item.action || '')).length;
  const createLogs = logs.filter((item) => /tạo|create/i.test(item.action || '')).length;

  const resourceCards = useMemo(() => ([
    {
      title: 'Tài liệu cộng tác',
      value: `${documents.length} tài liệu`,
      note: `${contracts.length} hợp đồng/pháp lý liên quan`,
      color: '#009688',
      icon: <CloudOutlined />,
    },
    {
      title: 'Kho tệp hiện thấy',
      value: `${files.length} mục`,
      note: `Dung lượng root: ${formatSize(totalFileBytes)}`,
      color: '#009688',
      icon: <SafetyCertificateOutlined />,
    },
    {
      title: 'Nhật ký kiểm toán gần đây',
      value: `${logs.length} bản ghi`,
      note: `${sensitiveLogs} thao tác nhạy cảm trong lô vừa tải`,
      color: '#D97706',
      icon: <AuditOutlined />,
    },
    {
      title: 'Cổng email doanh nghiệp',
      value: emailConfigured ? 'Đã cấu hình' : 'Chưa cấu hình',
      note: emailConfigured ? 'Có thể gửi kích hoạt và thông báo' : 'Luồng kích hoạt sẽ chỉ tạo tài khoản chờ',
      color: emailConfigured ? '#16A34A' : '#DC2626',
      icon: <MailOutlined />,
    },
  ]), [contracts.length, documents.length, emailConfigured, files.length, logs.length, sensitiveLogs, totalFileBytes]);

  return (
    <div className="kiyovn-overview-page">
      <div className="kiyovn-overview-header">
        <div>
          <h1 className="kiyovn-overview-title">Tổng quan quản trị hệ thống</h1>
          <div className="kiyovn-overview-subtitle">
            Tổng hợp số liệu thực tế từ tài khoản, hồ sơ nhân sự, tài liệu, tệp và nhật ký kiểm toán.
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <ExportMenuButton
            label="Xuất báo cáo"
            fileName="Bao_cao_quan_tri"
            title="Báo cáo tổng quan quản trị hệ thống"
            getMatrix={() => ({
              headers: ['Chỉ tiêu', 'Giá trị'],
              rows: [
                ['Tài khoản', stats?.totalUsers ?? 0],
                ['Tài khoản đang hoạt động', stats?.activeUsers ?? 0],
                ['Nhân sự', stats?.totalEmployees ?? 0],
                ['Nhân sự mới trong tháng', stats?.newEmployeesThisMonth ?? 0],
                ['Tài liệu cộng tác', documents.length],
                ['Hợp đồng và pháp lý', contracts.length],
                ['Hợp đồng chờ ký hoặc duyệt', pendingContracts],
                ['Hợp đồng đã ký', signedContracts],
                ['Mục trong kho tệp', files.length],
                ['Dung lượng kho tệp (byte)', totalFileBytes],
                ['Bản ghi nhật ký kiểm toán', logs.length],
                ['Thao tác nhạy cảm', sensitiveLogs],
                ['Cổng email đã cấu hình', emailConfigured ? 'Sẵn sàng' : 'Chưa cấu hình'],
              ],
            })}
          />
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadData()}>
            Làm mới
          </Button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
        <div className="kiyovn-kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tài khoản hệ thống</div>
            <span style={{ fontSize: 18, color: '#009688' }}><UsergroupAddOutlined /></span>
          </div>
          <div style={{ fontSize: 24, color: '#009688' }}>
            {stats?.totalUsers ?? 0}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
            {stats?.activeUsers ?? 0} tài khoản đang hoạt động
          </div>
        </div>

        <div className="kiyovn-kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Hồ sơ chờ duyệt</div>
            <span style={{ fontSize: 18, color: '#D97706' }}><ThunderboltOutlined /></span>
          </div>
          <div style={{ fontSize: 24, color: '#D97706' }}>
            {stats?.pendingApprovalsCount ?? 0}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
            {pendingContracts} hợp đồng đang chờ ký hoặc chờ duyệt
          </div>
        </div>

        <div className="kiyovn-kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Doanh thu phát sinh tháng</div>
            <span style={{ fontSize: 18, color: '#16A34A' }}><CheckCircleOutlined /></span>
          </div>
          <div style={{ fontSize: 24, color: '#16A34A' }}>
            {formatMoney(stats?.monthlyRevenue ?? 0)}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
            Chi ra {formatMoney(stats?.monthlyExpense ?? 0)}
          </div>
        </div>

        <div className="kiyovn-kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tài liệu đã ký xác nhận</div>
            <span style={{ fontSize: 18, color: '#009688' }}><CloudOutlined /></span>
          </div>
          <div style={{ fontSize: 24, color: 'var(--text-primary, #0F172A)' }}>
            {signedContracts}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
            Tính đến ngày {TODAY}
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
        {resourceCards.map((item) => (
          <div key={item.title} className="kiyovn-kpi-card">
            <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ color: item.color }}>{item.icon}</span> {item.title}
            </div>
            <div style={{ fontSize: 22, color: item.color }}>{item.value}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{item.note}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
        <div className="kiyovn-panel-card">
          <div style={{ fontSize: 14.5, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <AuditOutlined style={{ color: '#009688' }} /> Nhật ký kiểm toán gần đây
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {logs.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Chưa có nhật ký kiểm toán để hiển thị.</div>
            ) : logs.slice(0, 8).map((log) => (
              <div key={log.key} style={{ paddingBottom: 10, borderBottom: '1px solid var(--border-color, #F1F5F9)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>{log.action}</div>
                  <Tag color={/xóa|delete/i.test(log.action) ? 'error' : /tạo|create/i.test(log.action) ? 'success' : 'warning'} style={{ margin: 0 }}>
                    {log.module || 'Hệ thống'}
                  </Tag>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 3 }}>
                  {log.user} · {log.timestamp}
                </div>
                {log.detail ? <div style={{ fontSize: 11.5, color: 'var(--text-secondary, #475569)', marginTop: 2 }}>{log.detail}</div> : null}
              </div>
            ))}
          </div>
        </div>

        <div className="kiyovn-panel-card">
          <div style={{ fontSize: 14.5, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <MailOutlined style={{ color: emailConfigured ? '#16A34A' : '#DC2626' }} /> Tình trạng vận hành
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border-color, #F1F5F9)' }}>
              <span style={{ color: 'var(--text-muted, #64748B)' }}>Nhân sự mới trong tháng:</span>
              <span style={{ color: '#16A34A' }}>{stats?.newEmployeesThisMonth ?? 0}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border-color, #F1F5F9)' }}>
              <span style={{ color: 'var(--text-muted, #64748B)' }}>Tài liệu cộng tác đang quản lý:</span>
              <span style={{ color: '#009688' }}>{documents.length}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border-color, #F1F5F9)' }}>
              <span style={{ color: 'var(--text-muted, #64748B)' }}>Bản ghi tạo mới gần đây:</span>
              <span style={{ color: '#009688' }}>{createLogs}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border-color, #F1F5F9)' }}>
              <span style={{ color: 'var(--text-muted, #64748B)' }}>Cổng email doanh nghiệp:</span>
              <Tag color={emailConfigured ? 'success' : 'error'}>{emailConfigured ? 'Sẵn sàng' : 'Chưa cấu hình'}</Tag>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0' }}>
              <span style={{ color: 'var(--text-muted, #64748B)' }}>Kho tệp đang thấy ở root:</span>
              <span style={{ color: 'var(--text-primary, #0F172A)' }}>{formatSize(totalFileBytes)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
