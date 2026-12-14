import React, { useState } from 'react';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  BarcodeOutlined,
  CheckCircleOutlined,
  ScanOutlined,
  WarningOutlined,
  EyeOutlined,
  PrinterOutlined,
  SafetyCertificateOutlined,
  AuditOutlined,
  CheckOutlined,
  CloseCircleOutlined,
  QrcodeOutlined,
  FileDoneOutlined,
  ApartmentOutlined,
  DollarOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { DialogPaginationBar, useDialogPagination } from '../../components/DialogPaginationBar';
import { Modal, Drawer, Form, Input, Select, Button, message, Card, Tag, Alert, Progress } from '../../custom-ui';
import { exportRecordToPdf, exportRowsToXlsx } from '../../utils/fileExporter';

export interface ScannedItemDetail {
  assetId?: string;
  code: string;
  name: string;
  barcode: string;
  category: string;
  holder: string;
  location: string;
  auditStatus: 'Khớp chuẩn' | 'Thừa' | 'Thiếu hụt' | 'Hỏng hóc';
  scannedAt: string;
}

export interface AuditItem {
  key: string;
  auditCode: string;
  auditName: string;
  auditType: 'Định kỳ quý/năm' | 'Đột xuất chuyên đề' | 'Bàn giao quản lý kho';
  scope: string;
  location: string;
  department: string;
  startDate: string;
  endDate: string;
  auditorLeaderId?: string;
  auditorLeader: string;
  auditorMemberIds?: string[];
  auditorMembers: string;
  bookCount: number;
  actualCount: number;
  matchedCount: number;
  surplusCount: number;
  missingCount: number;
  damagedCount: number;
  discrepancy: number;
  bookValue: number;
  actualValue: number;
  diffValue: number;
  resolutionProposal: string;
  status: 'Đang tiến hành kiểm đếm' | 'Chờ đối soát & Giải trình' | 'Đã hoàn tất & Khớp 100%' | 'Đã trình HĐQT phê duyệt';
  notes: string;
  itemsList: ScannedItemDetail[];
}

import { useEffect } from 'react';
import { collectionsApi, employeesApi, systemApi, type EnterpriseEmployee } from '../../api/endpoints';
import { dataService } from '../../services/dataService';
import { EmployeeSelect } from '../hr/EmployeeSelect';
import { WHOLE_COMPANY_SCOPE, applyAuditScan, auditBook, auditSummary, missingAssets, type AuditAsset } from './assetAuditRules';

export const AssetAuditModule: React.FC = () => {
  const [data, setData] = useState<AuditItem[]>([]);
  const [employees, setEmployees] = useState<EnterpriseEmployee[]>([]);
  const [deptOptions, setDeptOptions] = useState<Array<{ label: string; value: string }>>([]);
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');

  // Modals & Drawers
  const [modalOpen, setModalOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<AuditItem | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [scannerModalOpen, setScannerModalOpen] = useState(false);
  const [scannedBarcode, setScannedBarcode] = useState('');
  const [activeAuditTarget, setActiveAuditTarget] = useState<AuditItem | null>(null);
  const [resolveModalOpen, setResolveModalOpen] = useState(false);
  const [resolveText, setResolveText] = useState('');
  const [assets, setAssets] = useState<AuditAsset[]>([]);
  const [companyName, setCompanyName] = useState('');
  const [scanDamaged, setScanDamaged] = useState(false);
  const [createScope, setCreateScope] = useState(WHOLE_COMPANY_SCOPE);
  const auditItemsPager = useDialogPagination(detailItem?.itemsList, drawerOpen ? detailItem?.key : null, 10);

  const [form] = Form.useForm();

  const resolveEmployeeName = (employeeId?: string, fallbackName = ''): string => {
    if (employeeId) {
      const emp = employees.find((e) => String(e.id || e.userId || '') === String(employeeId));
      if (emp) return emp.name || (emp as any).fullName || fallbackName;
    }
    return fallbackName;
  };

  const resolveLeaderDisplay = (item: AuditItem): string =>
    resolveEmployeeName(item.auditorLeaderId, item.auditorLeader || '');

  const resolveMembersDisplay = (item: AuditItem): string => {
    if (Array.isArray(item.auditorMemberIds) && item.auditorMemberIds.length > 0) {
      const resolved = item.auditorMemberIds
        .map((id) => resolveEmployeeName(id, ''))
        .filter(Boolean);
      if (resolved.length > 0) return resolved.join(', ');
    }
    return item.auditorMembers || '';
  };

  const loadData = async () => {
    try {
      const [res, orgUnits, assetRes, empRes] = await Promise.all([
        collectionsApi.get<AuditItem>('asset_audits', { limit: 500 }),
        dataService.fetchOrgUnitsList(),
        collectionsApi.get<AuditAsset>('asset_items', { limit: 5000 }),
        employeesApi.getAll().catch(() => ({ data: { data: [] as EnterpriseEmployee[] } })),
      ]);
      const list = res.data?.data || [];
      setData(list.map((item: any) => ({ ...item, key: item.key || item.id })));
      setDeptOptions(orgUnits.map((u) => ({ label: u, value: u })));
      setAssets(assetRes.data?.data || []);
      setEmployees(Array.isArray(empRes?.data?.data) ? empRes.data.data : []);
      systemApi.getCompanyProfile().then((response) => setCompanyName(response.data.profile?.companyName || response.data.profile?.fullName || '')).catch(() => undefined);
    } catch {
      setData([]);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  // Metrics
  const totalBookAssets = data.reduce((sum, d) => sum + d.bookCount, 0);
  const totalActualAssets = data.reduce((sum, d) => sum + d.actualCount, 0);
  const totalDiscrepancy = data.reduce((sum, d) => sum + Math.abs(d.discrepancy), 0);
  const auditAccuracyRate = totalBookAssets > 0 ? ((totalActualAssets / totalBookAssets) * 100).toFixed(1) : '100';

  const handleOpenCreate = () => {
    form.resetFields();
    const year = new Date().getFullYear();
    form.setFieldsValue({
      auditCode: `KK-${year}-${String(data.filter((item) => String(item.auditCode || '').startsWith(`KK-${year}-`)).length + 1).padStart(3, '0')}`,
      auditType: 'Định kỳ quý/năm',
      scope: WHOLE_COMPANY_SCOPE,
      startDate: new Date().toISOString().substring(0, 10),
      endDate: new Date(Date.now() + 5 * 86400000).toISOString().substring(0, 10),
    });
    setCreateScope(WHOLE_COMPANY_SCOPE);
    setModalOpen(true);
  };

  const handleCreate = async (values: any) => {
    // Số theo sổ lấy từ danh mục tài sản của phạm vi kiểm kê, không nhập tay.
    const leaderId = String(values.auditorLeaderId || '').trim();
    const memberIds: string[] = Array.isArray(values.auditorMemberIds)
      ? values.auditorMemberIds.map((v: any) => String(v || '').trim()).filter(Boolean)
      : [];
    if (!leaderId || memberIds.length === 0) {
      message.error('Vui lòng chọn Trưởng ban và Thành viên ban kiểm kê từ danh sách nhân sự hệ thống.');
      return;
    }
    const leaderName = resolveEmployeeName(leaderId, '');
    const memberNames = memberIds.map((id) => resolveEmployeeName(id, '')).filter(Boolean);
    const book = auditBook(assets, values.scope);
    const id = `audit-${crypto.randomUUID()}`;
    const newItem: AuditItem = {
      ...values,
      auditorLeaderId: leaderId,
      auditorLeader: leaderName,
      auditorMemberIds: memberIds,
      auditorMembers: memberNames.join(', '),
      key: id,
      bookCount: book.bookCount,
      actualCount: 0,
      matchedCount: 0,
      surplusCount: 0,
      missingCount: 0,
      damagedCount: 0,
      discrepancy: 0,
      bookValue: book.bookValue,
      actualValue: 0,
      diffValue: 0,
      resolutionProposal: '',
      status: 'Đang tiến hành kiểm đếm',
      itemsList: [],
    };
    try {
      await collectionsApi.create('asset_audits', newItem, id);
      message.success(`Đã khởi tạo đợt kiểm kê: ${values.auditCode}`);
      setModalOpen(false);
      form.resetFields();
      await loadData();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể khởi tạo đợt kiểm kê.');
    }
  };

  const handleOpenScanner = (audit: AuditItem) => {
    setActiveAuditTarget(audit);
    setScannedBarcode('');
    setScannerModalOpen(true);
  };

  // Lưu đợt kiểm kê đã cập nhật lên máy chủ rồi mới đổi trên màn hình.
  const saveAudit = async (updated: AuditItem) => {
    const { id: _serverId, key: _recordKey, ...patch } = updated as any;
    await collectionsApi.update('asset_audits', updated.key, patch);
    setData((prev) => prev.map((d) => (d.key === updated.key ? updated : d)));
    if (activeAuditTarget?.key === updated.key) setActiveAuditTarget(updated);
    if (detailItem?.key === updated.key) setDetailItem(updated);
  };

  const handleScanSubmit = async () => {
    if (!activeAuditTarget) return;
    try {
      const scan = applyAuditScan(activeAuditTarget, assets, scannedBarcode, new Date().toLocaleString('vi-VN', { hour12: false }), scanDamaged);
      if (scan.outcome === 'duplicate') { message.warning(`Mã ${scannedBarcode.trim()} đã được ghi nhận trong đợt này.`); return; }
      const updated: AuditItem = { ...activeAuditTarget, itemsList: scan.itemsList as AuditItem['itemsList'] };
      Object.assign(updated, auditSummary(updated));
      await saveAudit(updated);
      if (scan.outcome === 'matched') message.success(`Đã ghi nhận ${scan.line?.code} ${scan.line?.name}${scanDamaged ? ' (hỏng hóc)' : ''}.`);
      else if (scan.outcome === 'surplus') message.warning(`${scan.line?.code} ${scan.line?.name} thuộc đơn vị khác, ghi nhận là tài sản thừa.`);
      else message.warning(`Mã ${scannedBarcode.trim()} không có trong danh mục tài sản, ghi nhận là tài sản thừa.`);
      setScannedBarcode('');
      setScanDamaged(false);
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || 'Không ghi nhận được lần quét.');
    }
  };

  const handleOpenResolveModal = (audit: AuditItem) => {
    setActiveAuditTarget(audit);
    setResolveText(audit.resolutionProposal || 'Hội đồng thống nhất lập biên bản truy thu hoặc trích lập dự phòng tổn thất.');
    setResolveModalOpen(true);
  };

  const handleConfirmResolve = async () => {
    if (!activeAuditTarget) return;
    if (!resolveText.trim()) { message.error('Vui lòng nhập phương án xử lý chênh lệch.'); return; }
    try {
      await saveAudit({ ...activeAuditTarget, status: 'Đã trình HĐQT phê duyệt', resolutionProposal: resolveText.trim() });
      message.success(`Đã lưu phương án xử lý chênh lệch đợt ${activeAuditTarget.auditCode}.`);
      setResolveModalOpen(false);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không lưu được phương án xử lý.');
    }
  };

  const filteredData = data.filter((item) => {
    const leaderText = resolveLeaderDisplay(item);
    const matchSearch =
      (item.auditCode || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.auditName || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.location || '').toLowerCase().includes(searchText.toLowerCase()) ||
      leaderText.toLowerCase().includes(searchText.toLowerCase()) ||
      (item.scope || '').toLowerCase().includes(searchText.toLowerCase());

    const matchStatus = statusFilter === 'all' || item.status === statusFilter;
    const matchType = typeFilter === 'all' || item.auditType === typeFilter;

    return matchSearch && matchStatus && matchType;
  });

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {/* KPI Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tài sản đã kiểm kê thực tế</div>
          <div style={{ fontSize: 22, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
            {totalActualAssets} / {totalBookAssets} máy
          </div>
          <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>
            Tiến độ kiểm đếm: {totalBookAssets > 0 ? ((totalActualAssets / totalBookAssets) * 100).toFixed(0) : '0'}%
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Độ chính xác sổ sách</div>
          <div style={{ fontSize: 22, color: '#16A34A', marginTop: 4 }}>
            {auditAccuracyRate}% độ khớp
          </div>
          <div style={{ fontSize: 12, color: '#16A34A', marginTop: 2 }}>Chuẩn mực kế toán VAS/IFRS</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Chênh lệch cần giải trình</div>
          <div style={{ fontSize: 22, color: totalDiscrepancy > 0 ? '#DC2626' : '#16A34A', marginTop: 4 }}>
            {totalDiscrepancy} thiết bị lệch
          </div>
          <div style={{ fontSize: 12, color: totalDiscrepancy > 0 ? '#DC2626' : '#64748B', marginTop: 2 }}>
            {totalDiscrepancy > 0 ? 'Cần lập biên bản đối soát' : 'Không có chênh lệch tồn đọng'}
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tổng giá trị kiểm kê</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>
            {(data.reduce((s, d) => s + d.bookValue, 0) / 1000000000).toFixed(2)} tỷ ₫
          </div>
          <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>{data.length} đợt kiểm kê quy mô lớn</div>
        </div>
      </div>

      {/* Action Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#bbb' }} />}
            placeholder="Tìm theo mã đợt, tên kiểm kê, địa điểm, trưởng đoàn..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 340, borderRadius: 6 }}
            allowClear
          />
          <Select
            value={statusFilter}
            onChange={setStatusFilter}
            style={{ width: 190 }}
            options={[
              { label: 'Tất cả trạng thái', value: 'all' },
              { label: 'Đang tiến hành kiểm đếm', value: 'Đang tiến hành kiểm đếm' },
              { label: 'Chờ đối soát và giải trình', value: 'Chờ đối soát & Giải trình' },
              { label: 'Đã hoàn tất và khớp 100%', value: 'Đã hoàn tất & Khớp 100%' },
              { label: 'Đã trình HĐQT phê duyệt', value: 'Đã trình HĐQT phê duyệt' },
            ]}
          />
          <Select
            value={typeFilter}
            onChange={setTypeFilter}
            style={{ width: 170 }}
            options={[
              { label: 'Tất cả phân loại', value: 'all' },
              { label: 'Định kỳ quý/năm', value: 'Định kỳ quý/năm' },
              { label: 'Đột xuất chuyên đề', value: 'Đột xuất chuyên đề' },
              { label: 'Bàn giao quản lý kho', value: 'Bàn giao quản lý kho' },
            ]}
          />
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<DownloadOutlined />} onClick={() => { if (!filteredData.length) { message.warning('Không có đợt kiểm kê để xuất.'); return; } const exportData = filteredData.map((r) => ({ ...r, auditorLeader: resolveLeaderDisplay(r), auditorMembers: resolveMembersDisplay(r) })); const count = exportRowsToXlsx('Bien_ban_kiem_ke_05_TSCD', [{ title: 'Mã kiểm kê', dataIndex: 'auditCode' }, { title: 'Tên đợt kiểm kê', dataIndex: 'auditName' }, { title: 'Loại', dataIndex: 'auditType' }, { title: 'Phạm vi', dataIndex: 'scope' }, { title: 'Địa điểm', dataIndex: 'location' }, { title: 'Bộ phận', dataIndex: 'department' }, { title: 'Bắt đầu', dataIndex: 'startDate' }, { title: 'Kết thúc', dataIndex: 'endDate' }, { title: 'Trưởng đoàn', dataIndex: 'auditorLeader' }, { title: 'Thành viên', dataIndex: 'auditorMembers' }, { title: 'Số liệu sổ sách', dataIndex: 'bookCount' }, { title: 'Số liệu thực tế', dataIndex: 'actualCount' }, { title: 'Khớp', dataIndex: 'matchedCount' }, { title: 'Thừa', dataIndex: 'surplusCount' }, { title: 'Thiếu', dataIndex: 'missingCount' }, { title: 'Hỏng', dataIndex: 'damagedCount' }, { title: 'Giá trị sổ sách', dataIndex: 'bookValue' }, { title: 'Giá trị thực tế', dataIndex: 'actualValue' }, { title: 'Chênh lệch giá trị', dataIndex: 'diffValue' }, { title: 'Đề xuất xử lý', dataIndex: 'resolutionProposal' }, { title: 'Trạng thái', dataIndex: 'status' }], exportData); message.success(`Đã xuất ${count} đợt kiểm kê ra tệp Excel.`); }}>
            Xuất Mẫu 05-TSCĐ
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={handleOpenCreate}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Mở đợt kiểm kê mới
          </Button>
        </div>
      </div>

      {/* Main Table */}
      <div className="transparent-table-card">
        <KTable
          dataSource={filteredData}
          columns={[
            {
              title: 'Mã đợt, phân loại',
              key: 'code',
              width: 170,
              render: (_: any, r: AuditItem) => (
                <div>
                  <span style={{ color: '#009688', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <BarcodeOutlined /> {r.auditCode}
                  </span>
                  <Tag color="cyan" style={{ marginTop: 3 }}>
                    {r.auditType}
                  </Tag>
                </div>
              ),
            },
            {
              title: 'Tên đợt kiểm kê, phạm vi',
              key: 'name',
              render: (_: any, r: AuditItem) => (
                <div>
                  <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14 }}>{r.auditName}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                    Phạm vi: <span>{r.location}</span> ({r.department || r.scope})
                  </div>
                  <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>
                    Trưởng ban: {resolveLeaderDisplay(r)}
                  </div>
                </div>
              ),
            },
            {
              title: 'Sổ sách vs Thực tế',
              key: 'count',
              width: 190,
              render: (_: any, r: AuditItem) => (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                    <span style={{ color: 'var(--text-muted, #64748B)' }}>Sổ: <span>{r.bookCount}</span></span>
                    <span>-&gt;</span>
                    <span style={{ color: '#16A34A' }}>Thực: {r.actualCount}</span>
                  </div>
                  <Progress
                    percent={Math.min(100, Math.round((r.actualCount / (r.bookCount || 1)) * 100))}
                    strokeColor="#009688"
                    style={{ marginTop: 3 }}
                  />
                </div>
              ),
            },
            {
              title: 'Chênh lệch',
              key: 'diff',
              width: 140,
              render: (_: any, r: AuditItem) => {
                if (r.discrepancy === 0) {
                  return <Tag color="success">Khớp</Tag>;
                }
                return (
                  <div>
                    <Tag color="error">
                      {r.discrepancy > 0 ? `+${r.discrepancy} thừa` : `${r.discrepancy} thiếu`}
                    </Tag>
                    {r.damagedCount > 0 && <div style={{ fontSize: 12, color: '#D97706', marginTop: 2 }}><WarningOutlined /> {r.damagedCount} máy hỏng</div>}
                  </div>
                );
              },
            },
            {
              title: 'Thời gian',
              key: 'dates',
              width: 130,
              render: (_: any, r: AuditItem) => (
                <div style={{ fontSize: 12 }}>
                  <div>BĐ: {r.startDate}</div>
                  <div style={{ color: 'var(--text-muted, #64748B)' }}>KT: {r.endDate}</div>
                </div>
              ),
            },
            {
              title: 'Trạng thái',
              dataIndex: 'status',
              key: 'status',
              render: (s: string) => {
                let col = 'success';
                if (s.includes('Đang')) col = 'processing';
                if (s.includes('Chờ')) col = 'warning';
                if (s.includes('trình HĐQT')) col = 'purple';
                return <Tag color={col}>{s}</Tag>;
              },
            },
            {
              title: 'Thao tác',
              key: 'act',
              width: 220,
              render: (_: any, r: AuditItem) => (
                <div style={{ display: 'flex', gap: 6 }}>
                  <Button
                    icon={<EyeOutlined />}
                    onClick={() => {
                      setDetailItem(r);
                      setDrawerOpen(true);
                    }}
                    title="Xem biên bản kiểm kê"
                  >
                    Xem
                  </Button>
                  <Button
                    type="primary"
                    icon={<ScanOutlined />}
                    onClick={() => handleOpenScanner(r)}
                    style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                    title="Quét mã vạch Barcode/QR Code"
                  >
                    Quét
                  </Button>
                  {r.status === 'Chờ đối soát & Giải trình' && (
                    <Button
                      icon={<SafetyCertificateOutlined />}
                      onClick={() => handleOpenResolveModal(r)}
                      title="Xử lý chênh lệch"
                    >
                      Xử lý
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
          pagination={{ pageSize: 8 }}
        />
      </div>

      {/* MODAL: Mở đợt kiểm kê mới */}
      <Modal
        title="Khởi tạo đợt kiểm kê tài sản và thiết bị mới"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={760}
      >
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <Form.Item name="auditCode" label="Mã đợt kiểm kê" rules={[{ required: true }]}>
              <Input placeholder="Ví dụ: KK-2026-Q3-HN" />
            </Form.Item>
            <Form.Item name="auditType" label="Phân loại đợt kiểm kê" rules={[{ required: true }]}>
              <Select
                options={[
                  { label: 'Định kỳ quý/năm', value: 'Định kỳ quý/năm' },
                  { label: 'Đột xuất chuyên đề', value: 'Đột xuất chuyên đề' },
                  { label: 'Bàn giao quản lý kho', value: 'Bàn giao quản lý kho' },
                ]}
              />
            </Form.Item>
            <Form.Item name="scope" label="Phạm vi kiểm kê" rules={[{ required: true }]}>
              <Select
                placeholder="Đơn vị quản lý tài sản"
                onChange={(value: string) => setCreateScope(value)}
                options={[{ label: WHOLE_COMPANY_SCOPE, value: WHOLE_COMPANY_SCOPE }, ...deptOptions.filter((option) => option.value !== WHOLE_COMPANY_SCOPE)]}
              />
            </Form.Item>
          </div>

          <Form.Item name="auditName" label="Tên đợt kiểm kê tài sản" rules={[{ required: true, message: 'Nhập tên đợt kiểm kê' }]}>
            <Input placeholder="Ví dụ: Kiểm kê toàn bộ máy tính, màn hình và hạ tầng Data Center Quý 3/2026" />
          </Form.Item>

          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 12 }}>
            <Form.Item name="location" label="Địa điểm kiểm kê cụ thể" rules={[{ required: true }]}>
              <Input placeholder="Ví dụ: Trụ sở chính, tầng 3" />
            </Form.Item>
            <Form.Item name="department" label="Phòng ban chịu trách nhiệm">
              <Select
                options={deptOptions}
                placeholder="Chọn phòng ban..."
              />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="auditorLeaderId" label="Trưởng ban kiểm kê" rules={[{ required: true, message: 'Chọn trưởng ban kiểm kê' }]}>
              <EmployeeSelect
                valueKey="id"
                placeholder="Chọn trưởng ban kiểm kê"
                onCreated={(created) => setEmployees((prev) => [...prev.filter((item) => item.id !== created.id), created])}
              />
            </Form.Item>
            <Form.Item name="auditorMemberIds" label="Thành viên ban kiểm kê" rules={[{ required: true, message: 'Chọn thành viên ban kiểm kê' }]}>
              <EmployeeSelect
                valueKey="id"
                multiple
                placeholder="Chọn thành viên ban kiểm kê"
                onCreated={(created) => setEmployees((prev) => [...prev.filter((item) => item.id !== created.id), created])}
              />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 12 }}>
            <Form.Item label="Số lượng theo sổ">
              <Input readOnly value={`${auditBook(assets, createScope).bookCount} tài sản`} />
            </Form.Item>
            <Form.Item label="Giá trị còn lại theo sổ">
              <Input readOnly value={`${auditBook(assets, createScope).bookValue.toLocaleString('vi-VN')} ₫`} />
            </Form.Item>
            <Form.Item name="startDate" label="Ngày bắt đầu" rules={[{ required: true }]}>
              <Input type="date" />
            </Form.Item>
            <Form.Item name="endDate" label="Ngày kết thúc" rules={[{ required: true }]}>
              <Input type="date" />
            </Form.Item>
          </div>

          <Form.Item name="notes" label="Ghi chú, chỉ đạo kiểm kê">
            <Input placeholder="Yêu cầu kiểm tra kỹ số Serial, tình trạng dán tem niêm phong và đối chiếu người đang giữ máy" />
          </Form.Item>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy bỏ</Button>
            <Button type="primary" htmlType="submit" style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Xác nhận mở đợt kiểm kê
            </Button>
          </div>
        </Form>
      </Modal>

      {/* MODAL: Quét Barcode / QR Code Realtime */}
      <Modal
        title="Trình quét nhận diện mã vạch và QR Code tài sản"
        open={scannerModalOpen}
        onCancel={() => setScannerModalOpen(false)}
        footer={null}
        width={500}
      >
        {activeAuditTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 10 }}>
            <Alert
              message={`Đang kiểm kê: ${activeAuditTarget.auditCode}`}
              description={`Địa điểm: ${activeAuditTarget.location} | Đã quét: ${activeAuditTarget.actualCount} / ${activeAuditTarget.bookCount} thiết bị`}
              type="info"
              showIcon
            />

            <div style={{ textAlign: 'center', background: 'var(--bg-surface, #FFFFFF)', padding: 20, borderRadius: 8, border: '1px dashed #009688' }}>
              <QrcodeOutlined style={{ fontSize: 48, color: '#009688' }} />
              <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)', marginTop: 8 }}>
                Sẵn sàng tiếp nhận tín hiệu máy quét cầm tay
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                Hỗ trợ chuẩn mã vạch EAN-13, Code 128, QR Code, DataMatrix
              </div>
            </div>

            <div>
              <label style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)', display: 'block', marginBottom: 6 }}>
                Nhập hoặc bắn mã Barcode / QR Code:
              </label>
              <Input
                placeholder="Mã barcode hoặc mã tài sản"
                value={scannedBarcode}
                onChange={(e) => setScannedBarcode(e.target.value)}
                onPressEnter={handleScanSubmit}
                autoFocus
                style={{ fontSize: 14 }}
                suffix={<BarcodeOutlined style={{ color: '#009688' }} />}
              />
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
              <input type="checkbox" checked={scanDamaged} onChange={(event) => setScanDamaged(event.target.checked)} />
              Tài sản đang hỏng hóc
            </label>
            {missingAssets(activeAuditTarget, assets).length > 0 && (
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                Chưa quét: {missingAssets(activeAuditTarget, assets).slice(0, 8).map((asset) => asset.code).join(', ')}{missingAssets(activeAuditTarget, assets).length > 8 ? '...' : ''}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Ấn Enter để ghi nhận tức thì</span>
              <Button type="primary" icon={<ScanOutlined />} onClick={handleScanSubmit} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
                Ghi nhận quét
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* DRAWER: Xem Biên Bản Kiểm Kê Mẫu 05-TSCĐ */}
      <Drawer
        title="Biên Bản Kiểm Kê Tài Sản Cố Định"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={620}
      >
        {detailItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Header Document */}
            <div style={{ textAlign: 'center', borderBottom: '2px solid #009688', paddingBottom: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', letterSpacing: 0.5 }}>{(companyName || 'Chưa có tên đơn vị trong hồ sơ doanh nghiệp').toUpperCase()}</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)' }}>Mẫu số 05 - TSCĐ</div>
              <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
                BIÊN BẢN KIỂM KÊ TÀI SẢN CỐ ĐỊNH VÀ CCDC
              </div>
              <div style={{ fontSize: 13, color: '#009688' }}>
                Mã đợt: {detailItem.auditCode} · Thời điểm: {detailItem.endDate}
              </div>
            </div>

            {/* Committee Info */}
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', padding: 12, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)', fontSize: 13 }}>
              <div style={{ color: 'var(--text-primary, #0F172A)', marginBottom: 4 }}>HỘI ĐỒNG KIỂM KÊ GỒM CÓ:</div>
              <div>1. Ông/Bà: <span>{resolveLeaderDisplay(detailItem)}</span> - Trưởng ban</div>
              <div style={{ color: 'var(--text-secondary, #475569)', marginTop: 2 }}>2. Các thành viên: {resolveMembersDisplay(detailItem)}</div>
              <div style={{ color: 'var(--text-secondary, #475569)', marginTop: 2 }}>3. Địa điểm kiểm đếm: <span>{detailItem.location}</span></div>
            </div>

            {/* Matrix Result Table */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#009688', color: '#FFF', textAlign: 'center' }}>
                    <th style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)' }}>Chỉ tiêu kiểm kê</th>
                    <th style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)' }}>Theo sổ sách</th>
                    <th style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)' }}>Thực tế kiểm đếm</th>
                    <th style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)' }}>Chênh lệch</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)' }}>Số lượng tài sản</td>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)', textAlign: 'center' }}>{detailItem.bookCount}</td>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)', textAlign: 'center', color: '#16A34A' }}>{detailItem.actualCount}</td>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)', textAlign: 'center', color: detailItem.discrepancy === 0 ? '#16A34A' : '#DC2626' }}>
                      {detailItem.discrepancy === 0 ? '0' : detailItem.discrepancy}
                    </td>
                  </tr>
                  <tr>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)' }}>Tổng giá trị</td>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)', textAlign: 'right' }}>{detailItem.bookValue.toLocaleString('vi-VN')} ₫</td>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)', textAlign: 'right' }}>{detailItem.actualValue.toLocaleString('vi-VN')} ₫</td>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)', textAlign: 'right', color: detailItem.diffValue < 0 ? '#DC2626' : '#16A34A' }}>
                      {detailItem.diffValue.toLocaleString('vi-VN')} ₫
                    </td>
                  </tr>
                  <tr>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)' }}>Phẩm chất: Đang dùng tốt</td>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)', textAlign: 'center' }}>-</td>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)', textAlign: 'center', color: '#16A34A' }}>{detailItem.matchedCount} thiết bị</td>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)', textAlign: 'center' }}>
                      {detailItem.bookCount > 0 ? `${Math.round((detailItem.matchedCount / detailItem.bookCount) * 100)}%` : '-'}
                    </td>
                  </tr>
                  <tr>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)' }}>Phẩm chất: Hỏng hóc</td>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)', textAlign: 'center' }}>0</td>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)', textAlign: 'center', color: '#D97706' }}>{detailItem.damagedCount} thiết bị</td>
                    <td style={{ padding: '8px 6px', border: '1px solid var(--border-color, #E2E8F0)', textAlign: 'center', color: '#D97706' }}>Đề xuất sửa</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Resolution Proposal */}
            <div style={{ background: 'var(--color-accent-soft, #E0F2F1)', border: '1px solid var(--border-color, #E2E8F0)', padding: 12, borderRadius: 8, fontSize: 13 }}>
              <div style={{ color: '#009688' }}>Ý kiến nhận xét và phương án xử lý chênh lệch:</div>
              <div style={{ marginTop: 4, color: 'var(--text-primary, #0F172A)' }}>{detailItem.resolutionProposal}</div>
            </div>

            {/* Scanned Items Sample */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 10, fontSize: 13 }}>
              <div style={{ color: 'var(--text-primary, #0F172A)' }}>Nhật ký quét thực tế gần nhất ({detailItem.itemsList?.length || 0} mục):</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6, maxHeight: 260, overflowY: 'auto' }}>
                {auditItemsPager.pageItems.map((it, idx) => (
                  <div key={it.assetId || it.code || (auditItemsPager.startIndex + idx)} style={{ display: 'flex', justifyContent: 'space-between', border: '1px solid var(--border-color, #E2E8F0)', padding: '4px 8px', borderRadius: 4 }}>
                    <span>{it.code} - {it.name} ({it.holder})</span>
                    <Tag color={it.auditStatus === 'Khớp chuẩn' ? 'success' : 'error'}>{it.auditStatus}</Tag>
                  </div>
                ))}
              </div>
              <DialogPaginationBar
                current={auditItemsPager.page}
                pageSize={auditItemsPager.pageSize}
                total={auditItemsPager.total}
                unitLabel="mục"
                onChange={auditItemsPager.onChange}
              />
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <Button
                icon={<PrinterOutlined />}
                onClick={() => exportRecordToPdf(`Bien_ban_kiem_ke_${detailItem.auditCode}`, `BIEN BAN KIEM KE ${detailItem.auditCode}`, [['Tên đợt kiểm kê', detailItem.auditName], ['Loại', detailItem.auditType], ['Phạm vi', detailItem.scope], ['Địa điểm', detailItem.location], ['Bộ phận', detailItem.department], ['Thời gian', `${detailItem.startDate} đến ${detailItem.endDate}`], ['Trưởng đoàn', resolveLeaderDisplay(detailItem)], ['Thành viên', resolveMembersDisplay(detailItem)], ['Số liệu sổ sách', detailItem.bookCount], ['Số liệu thực tế', detailItem.actualCount], ['Khớp', detailItem.matchedCount], ['Thừa', detailItem.surplusCount], ['Thiếu', detailItem.missingCount], ['Hỏng', detailItem.damagedCount], ['Giá trị sổ sách', detailItem.bookValue], ['Giá trị thực tế', detailItem.actualValue], ['Chênh lệch giá trị', detailItem.diffValue], ['Đề xuất xử lý', detailItem.resolutionProposal], ['Trạng thái', detailItem.status], ...detailItem.itemsList.map((line, index): [string, string] => [`Tài sản ${index + 1}`, `${line.code} ${line.name} | ${line.holder} | ${line.location} | ${line.auditStatus}`])])}
                style={{ flex: 1 }}
              >
                In Mẫu 05-TSCĐ (PDF)
              </Button>
              <Button
                type="primary"
                icon={<ScanOutlined />}
                onClick={() => handleOpenScanner(detailItem)}
                style={{ backgroundColor: '#009688', borderColor: '#009688', flex: 1 }}
              >
                Tiếp tục quét Barcode
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      {/* MODAL: Xử lý chênh lệch kiểm kê */}
      <Modal
        title="Phương án xử lý chênh lệch và giải trình kiểm kê"
        open={resolveModalOpen}
        onCancel={() => setResolveModalOpen(false)}
        footer={null}
        width={480}
      >
        {activeAuditTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 10 }}>
            <Alert
              message={`Xử lý chênh lệch: ${activeAuditTarget.auditCode}`}
              description={`Số lượng lệch: ${activeAuditTarget.discrepancy} thiết bị | Số lượng hư hỏng: ${activeAuditTarget.damagedCount} thiết bị.`}
              type="warning"
              showIcon
            />

            <div>
              <label style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)', display: 'block', marginBottom: 6 }}>
                Nội dung giải trình và kiến nghị Ban Giám Đốc:
              </label>
              <Input.TextArea
                rows={4}
                value={resolveText}
                onChange={(e) => setResolveText(e.target.value)}
                placeholder="Nhập phương án thu hồi tài sản thiếu, trích khấu hao đền bù hoặc thanh lý tài sản hỏng..."
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
              <Button onClick={() => setResolveModalOpen(false)}>Hủy</Button>
              <Button
                type="primary"
                icon={<CheckCircleOutlined />}
                onClick={handleConfirmResolve}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              >
                Trình Ban Giám Đốc Duyệt
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

