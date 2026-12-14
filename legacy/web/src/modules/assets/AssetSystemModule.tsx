import { dataService } from '../../services/dataService';
import React, { useEffect, useState } from 'react';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  SettingOutlined,
  AppstoreOutlined,
  EnvironmentOutlined,
  ShopOutlined,
  FileTextOutlined,
  CheckCircleOutlined,
  EyeOutlined,
  PrinterOutlined,
  ThunderboltOutlined,
  NumberOutlined,
  DollarOutlined,
  SafetyCertificateOutlined,
  UserOutlined,
  CopyOutlined,
  CheckOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  AuditOutlined,
  BankOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Modal, Drawer, Form, Input, Select, Button, message, Card, Tag, Alert, Progress, Tooltip } from '../../custom-ui';
import { EmployeeSelect } from '../hr/EmployeeSelect';
import { useLocation, useNavigate } from 'react-router-dom';
import { crmContactsApi, employeesApi, type CrmContact, type EnterpriseEmployee } from '../../api/endpoints';
import { fetchAllCollectionRows } from '../attendance/TimesheetBoardDialog';
import { downloadFile, generateValidPdfBlob, generateValidXlsxBlob } from '../../utils/fileExporter';

export interface SystemConfigItem {
  key: string;
  code: string;
  name: string;
  category: 'Vị trí & Tủ Rack' | 'Nhóm & Loại tài sản' | 'Định mức cấp phát chức danh' | 'Quy tắc sinh mã tự động' | 'Mẫu văn bản & Quy trình' | 'Nhà cung cấp';
  details: string;
  scope: string; // Toàn công ty / Keangnam / IDC Viettel / TP.HCM
  allocatedRole: string; // Chức danh áp dụng
  standardPackage: string; // Gói thiết bị tiêu chuẩn
  budgetLimit: number; // Hạn mức kinh phí tối đa
  prefixPattern: string; // Pattern sinh mã: TS-SRV-{YYYY}-{####}
  depreciationMonthsDefault: number;
  responsiblePerson: string;
  responsiblePersonId?: string;
  status: 'Đang áp dụng' | 'Tạm ngưng';
  notes: string;
}

const INITIAL_CONFIGS: SystemConfigItem[] = [];

export const AssetSystemModule: React.FC<{ subType?: string }> = ({ subType }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const currentPath = location.pathname.replace(/^\/admin/, '');

  let initialTab = 'all';
  if (currentPath.includes('/org')) initialTab = 'Đơn vị tổ chức';
  else if (currentPath.includes('/types') || currentPath.includes('/groups')) initialTab = 'Nhóm & Loại tài sản';
  else if (currentPath.includes('/locations')) initialTab = 'Vị trí & Tủ Rack';
  else if (currentPath.includes('/quotas')) initialTab = 'Định mức cấp phát chức danh';
  else if (currentPath.includes('/templates')) initialTab = 'Mẫu văn bản & Quy trình';
  else if (currentPath.includes('/suppliers')) initialTab = 'Nhà cung cấp';

  const [data, setData] = useState<SystemConfigItem[]>(INITIAL_CONFIGS);
  const [employees, setEmployees] = useState<EnterpriseEmployee[]>([]);
  const [officialOrgUnits, setOfficialOrgUnits] = useState<any[]>([]);
  const [officialSuppliers, setOfficialSuppliers] = useState<CrmContact[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const list = dataService.getGenericData('asset_systems');
    setData(Array.isArray(list) ? list : []);
    let mounted = true;
    setLoading(true);
    void Promise.allSettled([
      dataService.refreshGenericData('asset_systems'),
      employeesApi.getAll(),
      fetchAllCollectionRows<any>('business_org_units'),
      crmContactsApi.getAll('supplier'),
    ])
      .then(([recordsRes, employeeRes, orgUnitsRes, suppliersRes]) => {
        if (!mounted) return;
        if (recordsRes.status === 'fulfilled') {
          setData(Array.isArray(recordsRes.value) ? recordsRes.value : []);
        } else {
          message.error('Không tải được cấu hình hệ thống tài sản.');
        }
        if (employeeRes.status === 'fulfilled') {
          setEmployees((employeeRes.value.data.data || []).filter((employee) => employee.isActive && employee.status !== 'Đã nghỉ việc'));
        }
        if (orgUnitsRes.status === 'fulfilled') {
          setOfficialOrgUnits(orgUnitsRes.value);
        }
        if (suppliersRes.status === 'fulfilled') {
          setOfficialSuppliers(suppliersRes.value.data?.data || []);
        }
      })
      .finally(() => { if (mounted) setLoading(false); });
    const unsub = dataService.subscribe(() => {
      const updated = dataService.getGenericData('asset_systems');
      if (mounted) setData(Array.isArray(updated) ? updated : []);
    });
    return () => { mounted = false; unsub(); };
  }, []);

  const [searchText, setSearchText] = useState('');
  const [activeTab, setActiveTab] = useState<string>(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const [modalOpen, setModalOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<SystemConfigItem | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [testGeneratedCode, setTestGeneratedCode] = useState<string>('');

  const [form] = Form.useForm();

  // Metrics
  const totalConfigs = data.length;
  const activeCount = data.filter((d) => d.status === 'Đang áp dụng').length;
  const quotaCount = data.filter((d) => d.category === 'Định mức cấp phát chức danh').length;
  const locationCount = data.filter((d) => d.category === 'Vị trí & Tủ Rack').length;
  const codeRuleCount = data.filter((d) => d.category === 'Quy tắc sinh mã tự động').length;

  const handleOpenCreate = () => {
    form.resetFields();
    form.setFieldsValue({
      code: `AS-CFG-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      category: 'Vị trí & Tủ Rack',
    });
    setModalOpen(true);
  };

  const handleCreate = async (values: any) => {
    if (saving) return;
    if (data.some((item) => item.code.trim().toLocaleLowerCase() === String(values.code || '').trim().toLocaleLowerCase())) {
      message.error('Mã cấu hình đã tồn tại.');
      return;
    }
    const budgetLimit = Number(values.budgetLimit ?? 0);
    const depreciationMonthsDefault = Number(values.depreciationMonthsDefault ?? 0);
    if (!Number.isSafeInteger(budgetLimit) || budgetLimit < 0 || !Number.isSafeInteger(depreciationMonthsDefault) || depreciationMonthsDefault < 0 || depreciationMonthsDefault > 1200) {
      message.error('Hạn mức phải là số nguyên không âm và thời gian khấu hao từ 0 đến 1.200 tháng.');
      return;
    }
    setSaving(true);
    try {
      const newItem = await dataService.createGenericRecord('asset_systems', {
        ...values,
        key: `asset-config-${crypto.randomUUID()}`,
        code: String(values.code || '').trim(),
        name: String(values.name || '').trim(),
        details: String(values.details || '').trim(),
        budgetLimit,
        depreciationMonthsDefault,
      }) as SystemConfigItem;
      message.success(`Đã lưu thiết lập ${newItem.code} lên máy chủ.`);
      setModalOpen(false);
      form.resetFields();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không lưu được thiết lập cấu hình.');
    } finally { setSaving(false); }
  };

  const handleToggleStatus = async (record: SystemConfigItem) => {
    if (saving) return;
    const nextSt = record.status === 'Đang áp dụng' ? 'Tạm ngưng' : 'Đang áp dụng';
    setSaving(true);
    try {
      const saved = await dataService.updateGenericRecord('asset_systems', { key: record.key, status: nextSt }) as SystemConfigItem;
      setData((previous) => previous.map((item) => item.key === saved.key ? saved : item));
      setDetailItem((previous) => previous?.key === saved.key ? saved : previous);
      message.success(`Đã lưu trạng thái ${saved.code}: ${saved.status}.`);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu trạng thái cấu hình.');
    } finally { setSaving(false); }
  };

  const handleTestGenerateCode = (pattern: string) => {
    const year = new Date().getFullYear();
    if (!pattern.includes('{YYYY}') || !pattern.includes('{####}')) {
      message.error('Quy tắc phải có {YYYY} và {####}.');
      return;
    }
    const seqBuffer = new Uint32Array(1);
    crypto.getRandomValues(seqBuffer);
    const randomSeq = String(seqBuffer[0] % 10_000).padStart(4, '0');
    const result = pattern.replace('{YYYY}', String(year)).replace('{####}', randomSeq);
    setTestGeneratedCode(result);
    message.info(`Mã xem trước: ${result}. Mã này chưa được đặt cho tài sản.`);
  };

  const filteredData = data.filter((item) => {
    const matchSearch =
      (item.code || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.name || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.category || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.scope || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.allocatedRole || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.details || '').toLowerCase().includes(searchText.toLowerCase());

    const matchTab = activeTab === 'all' || item.category === activeTab;

    return matchSearch && matchTab;
  });

  const exportConfigs = () => downloadFile('Danh_muc_cau_hinh_tai_san.xlsx', generateValidXlsxBlob([
    ['Mã cấu hình', 'Tên', 'Phân loại', 'Nội dung', 'Phạm vi', 'Đối tượng', 'Gói tiêu chuẩn', 'Hạn mức', 'Khấu hao mặc định (tháng)', 'Quy tắc sinh mã', 'Người phụ trách', 'Trạng thái'],
    ...filteredData.map((item) => [item.code, item.name, item.category, item.details, item.scope, item.allocatedRole, item.standardPackage, item.budgetLimit, item.depreciationMonthsDefault, item.prefixPattern, item.responsiblePerson, item.status]),
  ]));

  const printConfig = (item: SystemConfigItem) => downloadFile(`${item.code.replace(/[^a-z0-9_-]/gi, '_')}_Quy_chuan_tai_san.pdf`, generateValidPdfBlob('QUY CHUẨN CẤU HÌNH TÀI SẢN', `${item.code} | ${item.name}`, [
    `Phân loại: ${item.category}`,
    `Phạm vi: ${item.scope}`,
    `Đối tượng: ${item.allocatedRole}`,
    `Trạng thái: ${item.status}`,
    `Gói tiêu chuẩn: ${item.standardPackage || 'Chưa ghi nhận'}`,
    `Hạn mức: ${Number(item.budgetLimit || 0).toLocaleString('vi-VN')} VNĐ`,
    `Khấu hao mặc định: ${Number(item.depreciationMonthsDefault || 0)} tháng`,
    `Quy tắc sinh mã: ${item.prefixPattern || 'Chưa cấu hình'}`,
    `Người phụ trách: ${item.responsiblePerson}`,
    `Nội dung: ${item.details}`,
    ...(item.notes ? [`Ghi chú: ${item.notes}`] : []),
    'Quy tắc mã và khấu hao được áp dụng khi khớp cấu hình đang hoạt động. Vị trí và nhà cung cấp hiện được gợi ý trong hồ sơ tài sản; định mức được hiển thị khi lập phiếu cấp phát để đối chiếu ngoại lệ.',
  ]));

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {/* KPI Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Quy chuẩn vị trí và tủ rack</div>
          <div style={{ fontSize: 22, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
            {locationCount} thiết lập
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Theo bản ghi đã lưu</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Định mức cấp phát theo chức danh</div>
          <div style={{ fontSize: 22, fontWeight: 400, color: '#009688', marginTop: 4 }}>
            {quotaCount} gói tiêu chuẩn
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Theo danh mục thiết lập</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Quy tắc sinh mã đã lưu</div>
          <div style={{ fontSize: 22, fontWeight: 400, color: '#16A34A', marginTop: 4 }}>{codeRuleCount} quy tắc</div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Có thể tạo mã xem trước trong hồ sơ</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Tổng tham số đang kích hoạt</div>
          <div style={{ fontSize: 22, fontWeight: 400, color: '#009688', marginTop: 4 }}>
            {activeCount}/{totalConfigs} quy chuẩn
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Trạng thái theo bản ghi cấu hình</div>
        </div>
      </div>

      {/* Filter Tabs Header */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        {[
          { key: 'all', label: 'Tất cả thiết lập' },
          { key: 'Đơn vị tổ chức', label: `Đơn vị tổ chức chính thức (${officialOrgUnits.length})` },
          { key: 'Nhà cung cấp', label: `Nhà cung cấp CRM (${officialSuppliers.length})`, icon: <BankOutlined style={{ color: '#6366F1' }} /> },
          { key: 'Vị trí & Tủ Rack', label: 'Vị trí và Tủ Rack IDC' },
          { key: 'Định mức cấp phát chức danh', label: 'Định mức theo chức danh', icon: <AuditOutlined style={{ color: 'var(--text-muted, #64748B)' }} /> },
          { key: 'Quy tắc sinh mã tự động', label: 'Quy tắc sinh mã tự động' },
          { key: 'Nhóm & Loại tài sản', label: 'Nhóm và Loại tài sản' },
          { key: 'Mẫu văn bản & Quy trình', label: 'Mẫu văn bản và Quy trình' },
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            style={{
              padding: '6px 14px',
              borderRadius: 6,
              border: '1px solid',
              borderColor: activeTab === tab.key ? '#009688' : '#E2E8F0',
              background: activeTab === tab.key ? '#E0F2F1' : '#FFFFFF',
              color: activeTab === tab.key ? '#00796B' : '#475569',
              fontWeight: 400,
              cursor: 'pointer',
              fontSize: 13,
              transition: 'all 0.2s ease',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Action Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#bbb' }} />}
            placeholder="Tìm theo mã, tên quy chuẩn, phạm vi, chức danh, mô tả..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 380, borderRadius: 6 }}
            allowClear
          />
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<DownloadOutlined />} disabled={!filteredData.length} onClick={exportConfigs}>
            Xuất Excel
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={handleOpenCreate}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Thêm thiết lập mới
          </Button>
        </div>
      </div>

      {/* Main Table / Consolidated Canonical Views */}
      {activeTab === 'Đơn vị tổ chức' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Alert
            type="info"
            showIcon
            message="Đồng bộ từ Cơ cấu tổ chức"
            description="Phân hệ Tài sản sử dụng trực tiếp danh mục đơn vị tổ chức chính thức để tránh trùng lặp và lệch mã phòng ban. Mọi thao tác thêm mới hoặc chỉnh sửa đơn vị thực hiện tại Cơ cấu tổ chức."
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="primary" onClick={() => navigate('/admin/business/org-units')} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Quản lý tại Cơ cấu tổ chức
            </Button>
          </div>
          <div className="transparent-table-card">
            <KTable
              loading={loading}
              rowKey="key"
              dataSource={officialOrgUnits.filter((unit: any) => {
                const q = searchText.trim().toLowerCase();
                if (!q) return true;
                return String(unit.code || '').toLowerCase().includes(q)
                  || String(unit.name || '').toLowerCase().includes(q)
                  || String(unit.manager || '').toLowerCase().includes(q);
              })}
              columns={[
                { title: 'Mã đơn vị', dataIndex: 'code', key: 'code', width: 150 },
                { title: 'Tên đơn vị', dataIndex: 'name', key: 'name' },
                { title: 'Đơn vị cha', dataIndex: 'parentUnit', key: 'parentUnit', render: (v: string) => v || 'Đơn vị gốc' },
                { title: 'Người phụ trách', dataIndex: 'manager', key: 'manager', render: (v: string) => v || 'Chưa gán' },
                { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 140, render: (s: string) => <Tag color={s === 'Tạm ngưng' ? 'default' : 'success'}>{s || 'Đang hoạt động'}</Tag> },
              ]}
              pagination={{ pageSize: 10 }}
            />
          </div>
        </div>
      ) : activeTab === 'Nhà cung cấp' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Alert
            type="info"
            showIcon
            message="Đồng bộ từ Danh bạ nhà cung cấp CRM"
            description="Phân hệ Tài sản dùng chung danh bạ nhà cung cấp chính thức với CRM và Kế toán theo mã số thuế và định danh chuẩn. Các bản ghi nhà cung cấp cũ (nếu còn) được giữ ở chế độ chỉ đọc để đối chiếu lịch sử."
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="primary" onClick={() => navigate('/admin/crm/suppliers')} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Quản lý tại Danh bạ nhà cung cấp CRM
            </Button>
          </div>
          <div className="transparent-table-card">
            <KTable
              loading={loading}
              rowKey="id"
              dataSource={officialSuppliers.filter((s) => {
                const q = searchText.trim().toLowerCase();
                if (!q) return true;
                return String(s.name || '').toLowerCase().includes(q)
                  || String(s.taxCode || '').toLowerCase().includes(q)
                  || String(s.phone || '').toLowerCase().includes(q)
                  || String(s.email || '').toLowerCase().includes(q);
              })}
              columns={[
                { title: 'Tên nhà cung cấp', dataIndex: 'name', key: 'name' },
                { title: 'Mã số thuế', dataIndex: 'taxCode', key: 'taxCode', width: 150, render: (v: string) => v || '-' },
                { title: 'Điện thoại', dataIndex: 'phone', key: 'phone', width: 140, render: (v: string) => v || '-' },
                { title: 'Email', dataIndex: 'email', key: 'email', render: (v: string) => v || '-' },
                { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 140, render: (s: string) => <Tag color={s === 'Ngừng giao dịch' ? 'default' : 'success'}>{s || 'Đang hợp tác'}</Tag> },
              ]}
              pagination={{ pageSize: 10 }}
            />
          </div>
          {filteredData.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginBottom: 6 }}>
                Bản ghi lịch sử nhà cung cấp cũ trong asset_systems (chỉ đọc - đã ngưng tạo mới): {filteredData.length} bản ghi
              </div>
              <div className="transparent-table-card">
                <KTable
                  dataSource={filteredData}
                  rowKey="key"
                  columns={[
                    { title: 'Mã cũ', dataIndex: 'code', key: 'code', width: 160 },
                    { title: 'Tên cấu hình cũ', dataIndex: 'name', key: 'name' },
                    { title: 'Ghi chú SLA', dataIndex: 'details', key: 'details' },
                    { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 130, render: (s: string) => <Tag>{s}</Tag> },
                  ]}
                  pagination={{ pageSize: 5 }}
                />
              </div>
            </div>
          )}
        </div>
      ) : (
      <div className="transparent-table-card">
        <KTable
          loading={loading}
          dataSource={filteredData}
          columns={[
            {
              title: 'Mã và Phân loại',
              key: 'code',
              width: 180,
              render: (_: any, r: SystemConfigItem) => (
                <div>
                  <span style={{ fontWeight: 400, color: '#009688', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <SettingOutlined /> {r.code}
                  </span>
                  <Tag color="purple" style={{ marginTop: 3, fontSize: 11 }}>
                    {r.category}
                  </Tag>
                </div>
              ),
            },
            {
              title: 'Tên quy chuẩn và Nội dung thiết lập',
              key: 'info',
              render: (_: any, r: SystemConfigItem) => (
                <div>
                  <span style={{ color: 'var(--text-primary, #0F172A)', fontSize: 13.5 }}>{r.name}</span>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>{r.details}</div>
                  <div style={{ fontSize: 11.5, color: '#009688', marginTop: 2 }}>
                    Phạm vi: <span>{r.scope}</span> · Chức danh: <span>{r.allocatedRole}</span>
                  </div>
                  {r.prefixPattern && (
                    <div style={{ fontSize: 11, color: '#009688', marginTop: 2 }}>
                      Pattern sinh mã: <code>{r.prefixPattern}</code>
                    </div>
                  )}
                </div>
              ),
            },
            {
              title: 'Gói tiêu chuẩn và Hạn mức',
              key: 'pkg',
              width: 220,
              render: (_: any, r: SystemConfigItem) => (
                <div style={{ fontSize: 12 }}>
                  <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{r.standardPackage || 'Theo thỏa thuận'}</div>
                  {r.budgetLimit > 0 && (
                    <div style={{ color: '#16A34A', fontWeight: 400, marginTop: 2 }}>
                      Hạn mức: {r.budgetLimit.toLocaleString('vi-VN')} ₫
                    </div>
                  )}
                  {r.depreciationMonthsDefault > 0 && (
                    <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)' }}>
                      Khấu hao mặc định: {r.depreciationMonthsDefault} tháng
                    </div>
                  )}
                </div>
              ),
            },
            {
              title: 'Người quản lý',
              dataIndex: 'responsiblePerson',
              key: 'responsiblePerson',
              width: 160,
              render: (p: string) => <span style={{ fontSize: 12.5, fontWeight: 400 }}>{p}</span>,
            },
            {
              title: 'Trạng thái',
              dataIndex: 'status',
              key: 'status',
              width: 130,
              render: (s: string) => <Tag color={s === 'Đang áp dụng' ? 'success' : 'default'}>{s}</Tag>,
            },
            {
              title: 'Thao tác',
              key: 'act',
              width: 170,
              render: (_: any, r: SystemConfigItem) => (
                <div style={{ display: 'flex', gap: 6 }}>
                  <Button
                    icon={<EyeOutlined />}
                    onClick={() => {
                      setDetailItem(r);
                      setTestGeneratedCode('');
                      setDrawerOpen(true);
                    }}
                    title="Xem chi tiết thiết lập và thử sinh mã"
                  >
                    Xem
                  </Button>
                  <Tooltip title={r.status === 'Đang áp dụng' ? 'Tạm ngưng áp dụng' : 'Kích hoạt áp dụng'}>
                    <Button
                      disabled={saving}
                      icon={r.status === 'Đang áp dụng' ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                      onClick={() => void handleToggleStatus(r)}
                      style={{ color: r.status === 'Đang áp dụng' ? '#D97706' : '#009688' }}
                    />
                  </Tooltip>
                </div>
              ),
            },
          ]}
          pagination={{ pageSize: 8 }}
        />
      </div>
      )}

      {/* MODAL: Thêm thiết lập cấu hình mới 100% trường nhập */}
      <Modal
        title="Thêm Mới Thiết Lập Quy Chuẩn Hệ Thống Tài Sản"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={760}
      >
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: 12 }}>
            <Form.Item name="code" label="Mã cấu hình / Quy chuẩn" rules={[{ required: true }]}>
              <Input placeholder="Ví dụ: SYS-QTA-SALES" />
            </Form.Item>
            <Form.Item name="category" label="Phân loại thiết lập" rules={[{ required: true }]}>
              <Select
                options={[
                  { label: 'Vị trí và Tủ Rack IDC', value: 'Vị trí & Tủ Rack' },
                  { label: 'Định mức cấp phát chức danh', value: 'Định mức cấp phát chức danh' },
                  { label: 'Quy tắc sinh mã tự động', value: 'Quy tắc sinh mã tự động' },
                  { label: 'Nhóm và Loại tài sản', value: 'Nhóm & Loại tài sản' },
                  { label: 'Mẫu văn bản và Quy trình', value: 'Mẫu văn bản & Quy trình' },
                ]}
              />
            </Form.Item>
          </div>

          <Form.Item name="name" label="Tên danh mục / Tiêu đề quy chuẩn" rules={[{ required: true, message: 'Nhập tên thiết lập' }]}>
            <Input placeholder="Ví dụ: Định Mức Cấp Phát Khối Kinh Doanh & Sale Manager" />
          </Form.Item>

          <Form.Item name="details" label="Nội dung quy định / Mô tả kỹ thuật" rules={[{ required: true }]}>
            <Input.TextArea rows={2} placeholder="Chi tiết quy định, định mức hoặc tiêu chuẩn chất lượng..." />
          </Form.Item>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="scope" label="Phạm vi áp dụng" rules={[{ required: true }]}>
              <Input placeholder="Ví dụ: Trụ sở Keangnam & Chi nhánh TP.HCM" />
            </Form.Item>
            <Form.Item name="allocatedRole" label="Chức danh / Đối tượng áp dụng" rules={[{ required: true }]}>
              <Input placeholder="Ví dụ: Sale Executive / Account Manager" />
            </Form.Item>
          </div>

          <Form.Item name="standardPackage" label="Gói thiết bị / Cấu hình tiêu chuẩn">
            <Input placeholder="Ví dụ: 01 Laptop mỏng nhẹ i5 16GB RAM + Chuột không dây Logitech" />
          </Form.Item>

          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: 12 }}>
            <Form.Item name="budgetLimit" label="Hạn mức kinh phí tối đa (VNĐ)">
              <Input type="number" min={0} step={5000000} placeholder="Ví dụ: 25000000" />
            </Form.Item>
            <Form.Item name="depreciationMonthsDefault" label="Khấu hao mặc định">
              <Input type="number" min={0} placeholder="Ví dụ: 24" />
            </Form.Item>
            <Form.Item name="prefixPattern" label="Pattern sinh mã">
              <Input placeholder="TS-SALE-{YYYY}-{####}" />
            </Form.Item>
          </div>

          <Form.Item name="responsiblePersonId" label="Người phụ trách kiểm soát / Ban hành" rules={[{ required: true, message: 'Chọn nhân viên đang hoạt động.' }]}>
            <EmployeeSelect valueKey="id" />
          </Form.Item>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy bỏ</Button>
            <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Lưu thiết lập quy chuẩn
            </Button>
          </div>
        </Form>
      </Modal>

      {/* DRAWER: Xem Chi Tiết Thiết Lập & Test Sinh Mã */}
      <Drawer
        title="Hồ Sơ Quy Chuẩn Cấu Hình &amp; Thử Nghiệm Sinh Mã"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={620}
      >
        {detailItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Header Document */}
            <div style={{ background: 'var(--bg-subtle, #F8FAFC)', padding: 14, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: 12, color: '#009688', fontWeight: 400 }}>{detailItem.code}</div>
                  <div style={{ fontSize: 16, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginTop: 2 }}>{detailItem.name}</div>
                </div>
                <Tag color={detailItem.status === 'Đang áp dụng' ? 'success' : 'default'}>{detailItem.status}</Tag>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                Phân loại: <span>{detailItem.category}</span> · Phạm vi: <span>{detailItem.scope}</span>
              </div>
            </div>

            {/* Matrix Stats */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12, background: '#F0FDF4' }}>
                <div style={{ fontSize: 11, color: '#166534' }}>HẠN MỨC NGÂN SÁCH</div>
                <div style={{ fontSize: 18, fontWeight: 400, color: '#16A34A', marginTop: 2 }}>
                  {detailItem.budgetLimit > 0 ? `${detailItem.budgetLimit.toLocaleString('vi-VN')} ₫` : 'Không giới hạn'}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)' }}>Chức danh: {detailItem.allocatedRole}</div>
              </div>

              <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12, background: 'var(--color-accent-soft, #E0F2F1)' }}>
                <div style={{ fontSize: 11, color: '#009688' }}>KHẤU HAO MẶC ĐỊNH</div>
                <div style={{ fontSize: 18, fontWeight: 400, color: '#009688', marginTop: 2 }}>
                  {detailItem.depreciationMonthsDefault > 0 ? `${detailItem.depreciationMonthsDefault} tháng` : 'Theo thực tế'}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)' }}>Người phụ trách: {detailItem.responsiblePerson}</div>
              </div>
            </div>

            {/* Standard Package Info */}
            <div style={{ background: 'var(--bg-subtle, #F8FAFC)', padding: 12, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)', fontSize: 12.5 }}>
              <div><span>Gói cấu hình tiêu chuẩn:</span> {detailItem.standardPackage || 'Theo từng yêu cầu cụ thể'}</div>
              <div style={{ marginTop: 4 }}><span>Chi tiết quy định:</span> {detailItem.details}</div>
              {detailItem.notes && <div style={{ marginTop: 4, color: 'var(--text-muted, #64748B)' }}><span>Ghi chú:</span> {detailItem.notes}</div>}
            </div>

            {/* Auto Code Generator Live Tester */}
            {detailItem.prefixPattern && (
              <div style={{ border: '1px solid #009688', borderRadius: 8, padding: 14, background: '#F0FDF4' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#009688', fontWeight: 400, fontSize: 13 }}>
                  <ThunderboltOutlined /> TRÌNH THỬ NGHIỆM SINH MÃ TỰ ĐỘNG
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary, #475569)', marginTop: 4 }}>
                  Cấu trúc Pattern: <code>{detailItem.prefixPattern}</code>
                </div>

                <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}>
                  <Button
                    type="primary"
                    icon={<NumberOutlined />}
                    onClick={() => handleTestGenerateCode(detailItem.prefixPattern)}
                    style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  >
                    Sinh mã thử nghiệm
                  </Button>
                  {testGeneratedCode && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 15, fontWeight: 400, color: 'var(--text-primary, #0F172A)', background: 'var(--bg-surface, #FFFFFF)', padding: '4px 10px', borderRadius: 4, border: '1px solid #CBD5E1' }}>
                        {testGeneratedCode}
                      </span>
                      <Tag color="blue">Mã xem trước</Tag>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <Button
                icon={<PrinterOutlined />}
                onClick={() => printConfig(detailItem)}
                style={{ flex: 1 }}
              >
                In quy chuẩn (PDF)
              </Button>
              <Button
                type="primary"
                icon={detailItem.status === 'Đang áp dụng' ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                disabled={saving}
                loading={saving}
                onClick={() => void handleToggleStatus(detailItem)}
                style={{ backgroundColor: detailItem.status === 'Đang áp dụng' ? '#D97706' : '#009688', borderColor: detailItem.status === 'Đang áp dụng' ? '#D97706' : '#009688', flex: 1 }}
              >
                {detailItem.status === 'Đang áp dụng' ? 'Tạm ngưng quy chuẩn' : 'Kích hoạt quy chuẩn'}
              </Button>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};

