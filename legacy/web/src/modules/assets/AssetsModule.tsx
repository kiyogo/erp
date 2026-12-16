import React, { useState, useEffect } from 'react';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import { useLocation } from 'react-router-dom';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  ReloadOutlined,
  InboxOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  QrcodeOutlined,
  PrinterOutlined,
  SafetyCertificateOutlined,
  ToolOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  WarningOutlined,
  SlidersOutlined,
  FilePdfOutlined,
} from '@ant-design/icons';
import { AutoBrandBadge } from '../../components/BrandLogo';
import { DepartmentSelect, PartnerNameField } from '../finance/FinanceMasterSelects';
import { EmployeeSelect } from '../hr/EmployeeSelect';
import { KTable } from '../../components/KTable';
import { companyHeading, useCompanyIdentity } from '../../services/companyIdentity';
import { Modal, Drawer, Form, Input, Select, Button, message, Card, Tag, Table, Progress, Checkbox } from '../../custom-ui';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import { ASSET_CLASS_OPTIONS, assetLifeGroupOptions } from './assetLifeGroups';
import { dataService } from '../../services/dataService';
import { collectionsApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { downloadFile, generateValidPdfBlob, generateValidXlsxBlob } from '../../utils/fileExporter';
import { buildQrMatrix, qrMatrixToSvg } from './qrCode';
import { Asset360Panel } from './Asset360Panel';
import { findCodePattern, findDepreciationDefault, generateAssetCode, getAssetSystemOptions, type AssetSystemRule } from './assetSystemRules';

export interface ComprehensiveAsset {
  key: string;
  code: string;
  barcode: string;
  name: string;
  category: 'Thiết bị IT' | 'Nội thất văn phòng' | 'Phương tiện & Vận chuyển' | 'Máy chủ & Hạ tầng IDC' | 'Máy móc & Thiết bị kỹ thuật';
  model: string;
  purchaseDate: string;
  supplier: string;
  originalPrice: number;
  depreciationMonths: number;
  accumulatedDepreciation: number;
  netBookValue: number;
  location: string;
  assignedTo: string;
  department: string;
  status: 'Đang sử dụng' | 'Trong kho' | 'Đang sửa chữa' | 'Chờ thanh lý' | 'Đã thanh lý';
  warrantyExpiry: string;
  specs: string;
  notes: string;
  history?: Array<{ key: string; date: string; action: string; actor: string; note: string }>;
  assetClass?: string;
  usefulLifeGroup?: string;
  taxDeductibleCost?: number;
  taxWarnings?: string[];
  ownershipProof?: string;
}

const INITIAL_EXTENDED_ASSETS: ComprehensiveAsset[] = [];

export const AssetsModule: React.FC = () => {
  const { user } = useAuth();
  const company = useCompanyIdentity();
  const location = useLocation();
  const currentPath = location.pathname.replace(/^\/admin/, '');

  const isReports = currentPath === '/assets/reports';
  const isUsage = currentPath === '/assets/usage';

  const [data, setData] = useState<ComprehensiveAsset[]>(INITIAL_EXTENDED_ASSETS);
  const [systemRules, setSystemRules] = useState<AssetSystemRule[]>([]);
  const autoCodeRef = React.useRef('');
  const autoDepreciationRef = React.useRef<number | undefined>(undefined);

  useEffect(() => {
    const list = dataService.getGenericData('asset_items');
    setData(Array.isArray(list) ? list : []);
    const unsub = dataService.subscribe(() => {
      const updated = dataService.getGenericData('asset_items');
      setData(Array.isArray(updated) ? updated : []);
    });
    return unsub;
  }, []);

  useEffect(() => {
    const updateRules = () => {
      const rules = dataService.getGenericData('asset_systems');
      setSystemRules(Array.isArray(rules) ? rules : []);
    };
    updateRules();
    let mounted = true;
    void dataService.refreshGenericData('asset_systems')
      .then((rules) => { if (mounted) setSystemRules(Array.isArray(rules) ? rules : []); })
      .catch(() => { /* Keep any cached rules available when refresh is offline. */ });
    const unsubscribe = dataService.subscribe(updateRules);
    return () => { mounted = false; unsubscribe(); };
  }, []);

  const [searchText, setSearchText] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');

  // Modals & Drawers state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ComprehensiveAsset | null>(null);
  const [detailItem, setDetailItem] = useState<ComprehensiveAsset | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrTarget, setQrTarget] = useState<ComprehensiveAsset | null>(null);

  const [form] = Form.useForm();
  const [deptOptions, setDeptOptions] = useState<Array<{ label: string; value: string }>>([]);

  useEffect(() => {
    void dataService.fetchOrgUnitsList().then((units) => {
      setDeptOptions(units.map((u) => ({ label: u, value: u })));
    });
  }, []);

  const totalOriginalPrice = data.reduce((sum, item) => sum + item.originalPrice, 0);
  const totalNetBookValue = data.reduce((sum, item) => sum + item.netBookValue, 0);
  const totalAccumulated = data.reduce((sum, item) => sum + (Number(item.accumulatedDepreciation) || 0), 0);
  const inUseCount = data.filter((d) => d.status === 'Đang sử dụng').length;
  const inStockCount = data.filter((d) => d.status === 'Trong kho').length;
  const inRepairCount = data.filter((d) => d.status === 'Đang sửa chữa').length;
  const categoryStats = Array.from(data.reduce((groups, item) => {
    const current = groups.get(item.category) || { name: item.category, count: 0, original: 0, net: 0 };
    groups.set(item.category, { ...current, count: current.count + 1, original: current.original + (Number(item.originalPrice) || 0), net: current.net + (Number(item.netBookValue) || 0) });
    return groups;
  }, new Map<string, { name: string; count: number; original: number; net: number }>()).values());
  const supplierOptions = getAssetSystemOptions(systemRules, 'Nhà cung cấp');
  const locationOptions = getAssetSystemOptions(systemRules, 'Vị trí & Tủ Rack');
  const departmentStats = Array.from(data.reduce((groups, item) => {
    const department = item.department || 'Chưa phân phòng ban';
    const current = groups.get(department) || { department, original: 0, net: 0 };
    groups.set(department, { ...current, original: current.original + (Number(item.originalPrice) || 0), net: current.net + (Number(item.netBookValue) || 0) });
    return groups;
  }, new Map<string, { department: string; original: number; net: number }>()).values());
  const usageHistory = data.flatMap((asset) => (Array.isArray(asset.history) ? asset.history : []).map((entry) => ({
    id: `${asset.key}:${entry.key}`, date: entry.date, code: asset.code, name: asset.name,
    action: entry.action, actor: entry.actor, recipient: asset.assignedTo, note: entry.note,
  }))).sort((a, b) => b.date.localeCompare(a.date));
  const assetColumns = [
    { title: 'Mã tài sản', key: 'code' }, { title: 'Barcode', key: 'barcode' }, { title: 'Tên tài sản', key: 'name' },
    { title: 'Nhóm', key: 'category' }, { title: 'Model / Seri', key: 'model' }, { title: 'Ngày mua', key: 'purchaseDate' },
    { title: 'Nhà cung cấp', key: 'supplier' }, { title: 'Nguyên giá', key: 'originalPrice' },
    { title: 'Hao mòn lũy kế', key: 'accumulatedDepreciation' }, { title: 'Giá trị còn lại', key: 'netBookValue' },
    { title: 'Vị trí', key: 'location' }, { title: 'Người sử dụng', key: 'assignedTo' }, { title: 'Phòng ban', key: 'department' }, { title: 'Trạng thái', key: 'status' },
  ];
  const usageColumns = [
    { title: 'Thời gian', key: 'date' }, { title: 'Mã tài sản', key: 'code' }, { title: 'Tên tài sản', key: 'name' },
    { title: 'Hành động', key: 'action' }, { title: 'Người thực hiện', key: 'actor' }, { title: 'Người tiếp nhận', key: 'recipient' }, { title: 'Ghi chú', key: 'note' },
  ];
  const exportAssetRows = (records: unknown[], fileName: string, columns: Array<{ title: string; key: string }>) => {
    const toCell = (value: unknown): string | number | boolean | null => {
      if (value == null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value as string | number | boolean | null;
      return JSON.stringify(value);
    };
    const rows = [columns.map((column) => column.title), ...records.map((record) => columns.map((column) => toCell((record as Record<string, unknown>)[column.key])))];
    downloadFile(fileName, generateValidXlsxBlob(rows));
    message.success(`Đã xuất ${records.length} dòng dữ liệu.`);
  };
  const qrSvg = (() => {
    if (!qrTarget) return '';
    try {
      return qrMatrixToSvg(buildQrMatrix(qrTarget.code));
    } catch {
      return '';
    }
  })();
  const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character] || character));
  const printAssetTag = () => {
    if (!qrSvg || !qrTarget) {
      message.error('Mã tài sản quá dài để tạo QR. Dùng mã có tối đa 32 byte.');
      return;
    }
    const printWindow = window.open('', '_blank', 'width=520,height=420');
    if (!printWindow) {
      message.error('Trình duyệt đã chặn cửa sổ in. Cho phép cửa sổ bật lên rồi thử lại.');
      return;
    }
    printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Tem tài sản ${escapeHtml(qrTarget.code)}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#0f172a}.label{width:320px;border:1px solid #334155;padding:16px;text-align:center}.qr{width:150px;height:150px;margin:14px auto}.qr svg{width:100%;height:100%}.code{font-size:20px;font-weight:bold;letter-spacing:1px}.meta{font-size:12px;margin-top:6px}</style></head><body><main class="label"><div style="font-size:12px;font-weight:bold">${escapeHtml(companyHeading(company))}</div><div class="qr">${qrSvg}</div><div class="code">${escapeHtml(qrTarget.code)}</div><div class="meta">${escapeHtml(qrTarget.name)}</div><div class="meta">${escapeHtml(qrTarget.department)} - ${escapeHtml(qrTarget.location)}</div></main></body></html>`);
    printWindow.document.close();
    printWindow.focus();
    printWindow.setTimeout(() => printWindow.print(), 250);
  };
  const currentActor = () => {
    return user?.name || (user as any)?.fullName || user?.email || 'Người dùng hiện tại';
  };

  const handleOpenCreate = () => {
    setEditingItem(null);
    form.resetFields();
    autoDepreciationRef.current = undefined;
    form.setFieldsValue({
      code: `TS-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      barcode: '',
      purchaseDate: '',
      warrantyExpiry: '',
      depreciationMonths: undefined,
      category: undefined,
      department: '',
      assignedToId: '',
      assignedTo: 'Chưa cấp phát',
      location: '',
      status: 'Trong kho',
      originalPrice: undefined,
    });
    autoCodeRef.current = form.getFieldValue('code');
    setModalOpen(true);
  };

  const handleOpenEdit = (item: ComprehensiveAsset) => {
    setEditingItem(item);
    autoCodeRef.current = '';
    autoDepreciationRef.current = undefined;
    form.setFieldsValue({
      ...item,
      assignedToId: (item as any).assignedToId || (item.assignedTo && item.assignedTo !== 'Chưa cấp phát' ? item.assignedTo : undefined),
    });
    setModalOpen(true);
  };

  const handleCreateCategoryChange = (category: string) => {
    if (editingItem) return;
    const currentCode = String(form.getFieldValue('code') || '');
    if (!currentCode || currentCode === autoCodeRef.current) {
      const pattern = findCodePattern(systemRules, category);
      const nextCode = generateAssetCode(pattern, new Date().getFullYear(), data.map((asset) => asset.code),
        () => `TS-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`);
      form.setFieldsValue({ code: nextCode });
      autoCodeRef.current = nextCode;
    }
    const currentMonths = Number(form.getFieldValue('depreciationMonths'));
    const defaultMonths = findDepreciationDefault(systemRules, category);
    if (defaultMonths !== undefined && (!currentMonths || currentMonths === autoDepreciationRef.current)) {
      form.setFieldsValue({ depreciationMonths: defaultMonths });
      autoDepreciationRef.current = defaultMonths;
    } else if (defaultMonths === undefined && currentMonths === autoDepreciationRef.current) {
      form.setFieldsValue({ depreciationMonths: undefined });
      autoDepreciationRef.current = undefined;
    }
  };

  const handleSave = async (values: any) => {
    const origPrice = Number(values.originalPrice);
    const depMonths = Number(values.depreciationMonths);
    const accum = values.accumulatedDepreciation !== undefined ? Number(values.accumulatedDepreciation) : 0;
    if (!Number.isFinite(origPrice) || origPrice < 0 || !Number.isFinite(depMonths) || depMonths <= 0 || !Number.isFinite(accum) || accum < 0 || accum > origPrice) {
      message.error('Kiểm tra nguyên giá, thời hạn khấu hao và hao mòn lũy kế.');
      return;
    }
    const normalizedCode = String(values.code || '').trim().toLocaleUpperCase();
    const normalizedBarcode = String(values.barcode || '').trim().replace(/\s+/g, '').toLocaleUpperCase();
    const duplicate = data.find((asset) => asset.key !== editingItem?.key && (asset.code?.trim().toLocaleUpperCase() === normalizedCode || (normalizedBarcode && asset.barcode?.replace(/\s+/g, '').toLocaleUpperCase() === normalizedBarcode)));
    if (duplicate) {
      message.error(`Mã tài sản hoặc mã barcode đã tồn tại trên ${duplicate.code}.`);
      return;
    }
    const historyEntry = {
      key: crypto.randomUUID(),
      date: new Date().toISOString(),
      action: editingItem ? 'Cập nhật hồ sơ tài sản' : 'Thêm tài sản vào danh mục',
      actor: currentActor(),
      note: editingItem ? 'Cập nhật thông tin hồ sơ.' : 'Khởi tạo hồ sơ tài sản.',
    };
    const common = {
      ...values,
      code: normalizedCode,
      barcode: normalizedBarcode,
      originalPrice: origPrice,
      depreciationMonths: depMonths,
      accumulatedDepreciation: accum,
      netBookValue: origPrice - accum,
      history: [historyEntry, ...(editingItem?.history || [])],
    };
    try {
      if (editingItem) {
        await collectionsApi.update('asset_items', editingItem.key, common);
        message.success(`Đã cập nhật thông tin tài sản: ${values.name}`);
      } else {
        const newItem: ComprehensiveAsset = { ...common, key: crypto.randomUUID(), status: values.status || 'Trong kho' };
        await collectionsApi.create('asset_items', newItem);
        message.success(`Đã thêm mới tài sản thành công: ${values.name}`);
      }
      await dataService.refreshGenericData('asset_items');
      setModalOpen(false);
      form.resetFields();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu hồ sơ tài sản.');
    }
  };

  const handleDelete = (asset: ComprehensiveAsset) => {
    Modal.confirm({
      title: 'Xác nhận xóa tài sản khỏi hệ thống?',
      content: `Bạn có chắc chắn muốn xóa tài sản "${asset.name}" (Mã: ${asset.code}) với nguyên giá ${(Number(asset.originalPrice) || 0).toLocaleString('vi-VN')} ₫ không? Thao tác này sẽ ghi nhận vào nhật ký kiểm toán.`,
      okText: 'Xác nhận xóa',
      cancelText: 'Hủy bỏ',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await collectionsApi.remove('asset_items', asset.key);
          await dataService.refreshGenericData('asset_items');
          message.success(`Đã xóa tài sản ${asset.code}`);
        } catch (error: any) {
          message.error(error?.response?.data?.message || 'Không thể xóa tài sản.');
          throw error;
        }
      },
    });
  };

  const filteredData = data.filter((item) => {
    const matchSearch =
      (item.name || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.code || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.barcode || '').includes(searchText) ||
      (item.model || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.assignedTo || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.location || '').toLowerCase().includes(searchText.toLowerCase());

    const matchCat = catFilter === 'all' || item.category === catFilter;
    const matchStatus = statusFilter === 'all' || item.status === statusFilter;
    const matchDept = deptFilter === 'all' || item.department === deptFilter;

    return matchSearch && matchCat && matchStatus && matchDept;
  });

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="assets" /></div>
      {/* KPI Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tổng nguyên giá tài sản toàn công ty</div>
          <div style={{ fontSize: 22, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
            {(Number(totalOriginalPrice) || 0).toLocaleString('vi-VN')} ₫
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Giá trị còn lại</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>
            {(Number(totalNetBookValue) || 0).toLocaleString('vi-VN')} ₫
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Hiện trạng khai thác và sử dụng</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>
            {inUseCount} đang dùng / {inStockCount} trong kho
          </div>
        </div>
      </div>

      {/* VIEW: REPORTS */}
      {isReports && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0 }}>Báo cáo danh mục tài sản hiện có</h3>
            <Button icon={<DownloadOutlined />} onClick={() => exportAssetRows(data, 'bao_cao_tai_san.xlsx', assetColumns)}>Xuất báo cáo</Button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16 }}>
            <Card title="Cơ Cấu Giá Trị Tài Sản Theo Nhóm Chủng Loại" style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {categoryStats.map((cat, idx) => {
                  const pct = totalOriginalPrice > 0 ? Math.round((cat.original / totalOriginalPrice) * 100) : 0;
                  const colors = ['#2563EB', '#009688', '#F59E0B', '#8B5CF6', '#DC2626'];
                  const color = colors[idx % colors.length];
                  return (
                    <div key={idx}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, fontSize: 13 }}>
                        <span>{cat.name} ({cat.count} TS)</span>
                        <span style={{ color }}>{(Number(cat.original) || 0).toLocaleString('vi-VN')} ₫ ({pct}%)</span>
                      </div>
                      <Progress percent={pct} strokeColor={color} showInfo={false} />
                    </div>
                  );
                })}
                {categoryStats.length === 0 && <div style={{ color: 'var(--text-muted, #64748B)' }}>Chưa có dữ liệu tài sản.</div>}
              </div>
            </Card>

            <Card title="Mức Độ Khấu Hao Theo Phòng Ban Trực Thuộc" style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {departmentStats.map((d, idx) => (
                  <div key={idx} style={{ background: 'var(--bg-surface, #FFFFFF)', padding: '10px 14px', borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <span>{d.department}</span>
                      <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Nguyên giá: {(Number(d.original) || 0).toLocaleString('vi-VN')} ₫</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <span style={{ color: '#009688', fontSize: 14 }}>{(Number(d.net) || 0).toLocaleString('vi-VN')} ₫</span>
                      <div style={{ fontSize: 12, color: '#16A34A' }}>Giá trị còn lại</div>
                    </div>
                  </div>
                ))}
                {departmentStats.length === 0 && <div style={{ color: 'var(--text-muted, #64748B)' }}>Chưa có dữ liệu phòng ban.</div>}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* VIEW: USAGE HISTORY */}
      {isUsage && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Nhật ký và lịch sử luân chuyển khai thác tài sản toàn công ty</h3>
            <Button icon={<DownloadOutlined />} onClick={() => exportAssetRows(usageHistory, 'nhat_ky_su_dung_tai_san.xlsx', usageColumns)}>
              Xuất nhật ký
            </Button>
          </div>
          <div className="transparent-table-card">
            <KTable
              enableExport={false}
              scroll={{ x: 'max-content' }}
              dataSource={usageHistory}
              columns={[
                { title: 'Thời gian', dataIndex: 'date', key: 'date', width: 150 },
                { title: 'Mã và tên tài sản', key: 'asset', render: (_: any, r: any) => <div><span style={{ color: '#009688' }}>{r.code}</span><div style={{ fontSize: 12 }}>{r.name}</div></div> },
                { title: 'Hành động', dataIndex: 'action', key: 'action', render: (a: string) => <Tag color="blue">{a}</Tag> },
                { title: 'Người thực hiện', dataIndex: 'actor', key: 'actor' },
                { title: 'Đơn vị / Người tiếp nhận', dataIndex: 'recipient', key: 'recipient', render: (rec: string) => <span style={{ color: 'var(--text-primary, #0F172A)' }}>{rec}</span> },
                { title: 'Ghi chú nghiệp vụ', dataIndex: 'note', key: 'note' },
              ]}
            />
          </div>
          {usageHistory.length === 0 && <div style={{ color: 'var(--text-muted, #64748B)' }}>Chưa có thao tác tạo hoặc sửa được ghi trong lịch sử tài sản.</div>}
        </div>
      )}

      {/* VIEW: DEFAULT ASSET LISTING */}
      {!isReports && !isUsage && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Action Toolbar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Input
                prefix={<SearchOutlined style={{ color: '#bbb' }} />}
                placeholder="Tìm mã TS, tên, serial, người dùng..."
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                style={{ width: 340, borderRadius: 6 }}
                allowClear
              />
              <Select
                value={catFilter}
                onChange={setCatFilter}
                style={{ width: 190 }}
                options={[
                  { label: 'Tất cả nhóm tài sản', value: 'all' },
                  { label: 'Thiết bị IT', value: 'Thiết bị IT' },
                  { label: 'Máy chủ và Hạ tầng IDC', value: 'Máy chủ & Hạ tầng IDC' },
                  { label: 'Nội thất văn phòng', value: 'Nội thất văn phòng' },
                  { label: 'Phương tiện và Vận chuyển', value: 'Phương tiện & Vận chuyển' },
                ]}
              />
              <Select
                value={statusFilter}
                onChange={setStatusFilter}
                style={{ width: 160 }}
                options={[
                  { label: 'Tất cả trạng thái', value: 'all' },
                  { label: 'Đang sử dụng', value: 'Đang sử dụng' },
                  { label: 'Trong kho', value: 'Trong kho' },
                  { label: 'Đang sửa chữa', value: 'Đang sửa chữa' },
                  { label: 'Chờ thanh lý', value: 'Chờ thanh lý' },
                ]}
              />
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <HelpGuideButton guideKey="assets_list" />
              <Button icon={<DownloadOutlined />} onClick={() => exportAssetRows(filteredData, 'danh_muc_tai_san.xlsx', assetColumns)}>
                Xuất Excel
              </Button>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={handleOpenCreate}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              >
                Thêm tài sản mới
              </Button>
            </div>
          </div>

          {/* Table Main */}
          <div className="transparent-table-card">
            <KTable
              enableExport={false}
              scroll={{ x: 'max-content' }}
              dataSource={filteredData}
              columns={[
                {
                  title: 'Mã TS và Barcode',
                  key: 'code',
                  width: 140,
                  render: (_: any, r: ComprehensiveAsset) => (
                    <div>
                      <span style={{ color: '#009688', display: 'flex', alignItems: 'center', gap: 4 }}>
                        <InboxOutlined /> {r.code}
                      </span>
                      <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', display: 'flex', alignItems: 'center', gap: 4 }}>
                        <QrcodeOutlined /> {r.barcode}
                      </div>
                    </div>
                  ),
                },
                {
                  title: 'Tên tài sản và Model',
                  key: 'name',
                  render: (_: any, r: ComprehensiveAsset) => (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <AutoBrandBadge text={`${r.name} ${r.model || ''}`} size={20} />
                      <div>
                        <span style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14 }}>{r.name}</span>
                        <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{r.model}</div>
                      </div>
                    </div>
                  ),
                },
                {
                  title: 'Nhóm tài sản',
                  dataIndex: 'category',
                  key: 'category',
                  render: (c: string) => {
                    let color = 'blue';
                    if (c.includes('IT')) color = 'cyan';
                    if (c.includes('Máy chủ')) color = 'geekblue';
                    if (c.includes('Phương tiện')) color = 'purple';
                    if (c.includes('Nội thất')) color = 'orange';
                    return <Tag color={color}>{c}</Tag>;
                  },
                },
                {
                  title: 'Nguyên giá và còn lại',
                  key: 'val',
                  render: (_: any, r: ComprehensiveAsset) => (
                    <div>
                      <span style={{ color: 'var(--text-primary, #0F172A)' }}>{(Number(r.originalPrice) || 0).toLocaleString('vi-VN')} ₫</span>
                      <div style={{ fontSize: 12, color: '#16A34A' }}>
                        Còn lại: {(Number(r.netBookValue) || 0).toLocaleString('vi-VN')} ₫
                      </div>
                    </div>
                  ),
                },
                {
                  title: 'Người dùng và phòng ban',
                  key: 'user',
                  render: (_: any, r: ComprehensiveAsset) => (
                    <div>
                      <div style={{ color: r.assignedTo === 'Chưa cấp phát' ? '#94A3B8' : '#1E293B' }}>
                        {r.assignedTo}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{r.department}</div>
                    </div>
                  ),
                },
                {
                  title: 'Vị trí đặt',
                  dataIndex: 'location',
                  key: 'location',
                  render: (loc: string) => <span style={{ fontSize: 12, color: 'var(--text-secondary, #475569)' }}>{loc}</span>,
                },
                {
                  title: 'Trạng thái',
                  dataIndex: 'status',
                  key: 'status',
                  render: (s: string) => {
                    let col = 'success';
                    if (s === 'Trong kho') col = 'processing';
                    if (s === 'Đang sửa chữa') col = 'warning';
                    if (s.includes('thanh lý')) col = 'error';
                    return <Tag color={col}>{s}</Tag>;
                  },
                },
                {
                  title: 'Thao tác',
                  key: 'act',
                  width: 170,
                  render: (_: any, r: ComprehensiveAsset) => (
                    <div style={{ display: 'flex', gap: 4 }}>
                      <Button
                        icon={<EyeOutlined />}
                        onClick={() => {
                          setDetailItem(r);
                          setDrawerOpen(true);
                        }}
                        title="Xem chi tiết hồ sơ tài sản"
                      />
                      <Button
                        icon={<QrcodeOutlined />}
                        onClick={() => {
                          setQrTarget(r);
                          setQrModalOpen(true);
                        }}
                        title="In tem mã vạch QR"
                      />
                      <Button
                        icon={<EditOutlined />}
                        onClick={() => handleOpenEdit(r)}
                        title="Chỉnh sửa tài sản"
                      />
                      <Button
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() => handleDelete(r)}
                        title="Xóa tài sản"
                      />
                    </div>
                  ),
                },
              ]}
              pagination={{ pageSize: 8 }}
            />
          </div>
        </div>
      )}

      {/* MODAL: Thêm / Chỉnh sửa tài sản 100% trường nhập */}
      <Modal
        title={editingItem ? `Chỉnh sửa tài sản: ${editingItem.code}` : 'Thêm mới tài sản cố định / CCDC'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={760}
      >
        <Form form={form} layout="vertical" onFinish={handleSave} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <Form.Item name="code" label="Mã tài sản" rules={[{ required: true, message: 'Nhập mã TS' }]}>
              <Input placeholder="Ví dụ: TS-IT-030" />
            </Form.Item>
            <Form.Item name="barcode" label="Mã Barcode / QR Quét" rules={[{ required: true, message: 'Nhập mã Barcode' }]}>
              <Input placeholder="Ví dụ: 8936001030" />
            </Form.Item>
            <Form.Item name="category" label="Nhóm tài sản" rules={[{ required: true }]}>
              <Select
                onChange={handleCreateCategoryChange}
                options={[
                  { label: 'Thiết bị IT', value: 'Thiết bị IT' },
                  { label: 'Máy chủ & Hạ tầng IDC', value: 'Máy chủ & Hạ tầng IDC' },
                  { label: 'Nội thất văn phòng', value: 'Nội thất văn phòng' },
                  { label: 'Phương tiện & Vận chuyển', value: 'Phương tiện & Vận chuyển' },
                  { label: 'Máy móc & Thiết bị kỹ thuật', value: 'Máy móc & Thiết bị kỹ thuật' },
                ]}
              />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 12 }}>
            <Form.Item name="name" label="Tên tài sản" rules={[{ required: true, message: 'Nhập tên tài sản' }]}>
              <Input placeholder="Ví dụ: Laptop ThinkPad X1 Carbon Gen 11" />
            </Form.Item>
            <Form.Item name="model" label="Model / Số Serial thiết bị" rules={[{ required: true, message: 'Nhập Model/Serial' }]}>
              <Input placeholder="Ví dụ: 21HM004FVA / Serial: PF4590X" />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <Form.Item name="supplier" label="Nhà cung cấp / Đơn vị bán">
              <PartnerNameField type="supplier" allowWalkIn placeholder="Chọn nhà cung cấp hoặc đơn vị bán" />
            </Form.Item>
            <Form.Item name="purchaseDate" label="Ngày mua / Bắt đầu dùng" rules={[{ required: true }]}>
              <Input type="date" />
            </Form.Item>
            <Form.Item name="warrantyExpiry" label="Hạn bảo hành chính hãng">
              <Input type="date" />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.9fr 0.9fr', gap: 12 }}>
            <Form.Item name="originalPrice" label="Nguyên giá mua vào" rules={[{ required: true, message: 'Nhập nguyên giá' }]}>
              <Input type="number" min={0} step={1000000} placeholder="Số tiền theo VNĐ, ví dụ: 35000000" />
            </Form.Item>
            <Form.Item name="depreciationMonths" label="Thời gian khấu hao" rules={[{ required: true }]}>
              <Input type="number" min={1} placeholder="36 tháng" />
            </Form.Item>
            <Form.Item name="status" label="Trạng thái hiện tại" rules={[{ required: true }]}>
              <Select
                options={[
                  { label: 'Đang sử dụng', value: 'Đang sử dụng' },
                  { label: 'Trong kho', value: 'Trong kho' },
                  { label: 'Đang sửa chữa', value: 'Đang sửa chữa' },
                  { label: 'Chờ thanh lý', value: 'Chờ thanh lý' },
                  { label: 'Đã thanh lý', value: 'Đã thanh lý' },
                ]}
              />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="department" label="Phòng ban / Khối quản lý" rules={[{ required: true }]}>
              <DepartmentSelect placeholder="Chọn phòng ban..." />
            </Form.Item>
            <Form.Item name="assignedToId" label="Cán bộ trực tiếp sử dụng">
              <EmployeeSelect
                valueKey="id"
                allowClear
                placeholder="Chọn nhân viên sử dụng"
                onSelectEmployee={(emp) => form.setFieldsValue({ assignedTo: emp ? String(emp.name || emp.fullName || '').trim() : 'Chưa cấp phát' })}
              />
            </Form.Item>
          </div>

          <Form.Item name="location" label="Vị trí lắp đặt / Bàn làm việc">
            <Input placeholder="Địa điểm thực tế đặt tài sản" list="asset-location-options" />
          </Form.Item>
          <datalist id="asset-location-options">{locationOptions.map((name) => <option key={name} value={name} />)}</datalist>

          <Form.Item name="specs" label="Cấu hình kỹ thuật / Phụ kiện đính kèm">
            <Input.TextArea rows={2} placeholder="Chi tiết CPU, RAM, Ổ cứng, Cáp sạc, Túi chống sốc..." />
          </Form.Item>

          <div style={{ color: 'var(--text-muted, #64748B)', margin: '4px 0 8px' }}>Thông tin pháp lý và khấu hao</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="assetClass" label="Phân loại tài sản"><Select allowClear options={ASSET_CLASS_OPTIONS} /></Form.Item>
            <Form.Item name="usefulLifeGroup" label="Nhóm theo khung khấu hao"><Select allowClear showSearch optionFilterProp="label" options={assetLifeGroupOptions} /></Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <Form.Item name="invoiceNumber" label="Số hóa đơn mua"><Input maxLength={80} /></Form.Item>
            <Form.Item name="invoiceDate" label="Ngày hóa đơn"><Input type="date" /></Form.Item>
            <Form.Item name="inUseDate" label="Ngày đưa vào sử dụng"><Input type="date" /></Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 12 }}>
            <Form.Item name="purchasePrice" label="Giá mua"><Input type="number" min={0} /></Form.Item>
            <Form.Item name="nonRefundableTax" label="Thuế không hoàn lại"><Input type="number" min={0} /></Form.Item>
            <Form.Item name="installCost" label="Vận chuyển, lắp đặt"><Input type="number" min={0} /></Form.Item>
            <Form.Item name="otherCost" label="Chi phí khác"><Input type="number" min={0} /></Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <Form.Item name="ownershipProof" label="Chứng từ quyền sở hữu"><Input maxLength={300} placeholder="Hóa đơn, hợp đồng, giấy đăng ký" /></Form.Item>
            <Form.Item name="registrationNumber" label="Biển số hoặc số đăng ký"><Input maxLength={40} /></Form.Item>
            <Form.Item name="vehicleSeats" label="Số chỗ ngồi (ô tô)"><Input type="number" min={1} max={100} /></Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <Form.Item name="yearOfManufacture" label="Năm sản xuất"><Input type="number" min={1900} /></Form.Item>
            <Form.Item name="countryOfOrigin" label="Nước sản xuất"><Input maxLength={100} /></Form.Item>
            <Form.Item name="fundingSource" label="Nguồn vốn đầu tư"><Input maxLength={160} /></Form.Item>
          </div>
          <div style={{ display: 'flex', gap: 24, marginBottom: 8 }}>
            <Form.Item name="usedAsset" valuePropName="checked"><Checkbox>Tài sản đã qua sử dụng</Checkbox></Form.Item>
            <Form.Item name="transportBusiness" valuePropName="checked"><Checkbox>Xe kinh doanh vận tải, du lịch, khách sạn</Checkbox></Form.Item>
          </div>

          <Form.Item name="notes" label="Ghi chú nghiệp vụ">
            <Input placeholder="Mục đích sử dụng hoặc điều kiện bàn giao..." />
          </Form.Item>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy bỏ</Button>
            <Button type="primary" htmlType="submit" style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              {editingItem ? 'Lưu cập nhật' : 'Tạo mới tài sản'}
            </Button>
          </div>
        </Form>
      </Modal>

      {/* DRAWER: Hồ sơ chi tiết tài sản 360 độ */}
      <Drawer
        title="Lý lịch và hồ sơ tài sản doanh nghiệp (360 độ)"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={680}
      >
        {detailItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Header Badge */}
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', padding: 16, borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: 12, color: '#009688' }}>{detailItem.code}</div>
                  <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)', marginTop: 2 }}>{detailItem.name}</div>
                </div>
                <Tag color={detailItem.status === 'Đang sử dụng' ? 'success' : 'processing'}>{detailItem.status}</Tag>
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginTop: 6 }}>{detailItem.model}</div>
            </div>

            {detailItem.taxWarnings && detailItem.taxWarnings.length > 0 && (
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid #F59E0B', padding: 14, borderRadius: 6, fontSize: 13, color: '#92400E' }}>
                <div style={{ marginBottom: 6 }}>Lưu ý khi tính thuế thu nhập doanh nghiệp</div>
                {detailItem.taxWarnings.map(warning => <div key={warning} style={{ marginTop: 4 }}>{warning}</div>)}
              </div>
            )}

            {/* Financial Status */}
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', padding: 14, borderRadius: 6 }}>
              <div style={{ fontSize: 14, color: '#009688', marginBottom: 8 }}>Giá trị tài chính và khấu hao</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 13 }}>
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Nguyên giá:</span>
                  <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14 }}>{(Number(detailItem.originalPrice) || 0).toLocaleString('vi-VN')} ₫</div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Giá trị còn lại:</span>
                  <div style={{ color: '#16A34A', fontSize: 14 }}>{(Number(detailItem.netBookValue) || 0).toLocaleString('vi-VN')} ₫</div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Hao mòn lũy kế:</span>
                  <div style={{ color: '#DC2626' }}>{(Number(detailItem.accumulatedDepreciation) || 0).toLocaleString('vi-VN')} ₫</div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Thời hạn trích:</span>
                  <div style={{ color: '#009688' }}>{detailItem.depreciationMonths} tháng</div>
                </div>
              </div>
            </div>

            {/* Assignment and Location */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted, #64748B)' }}>Người đang sử dụng:</span>
                <span style={{ color: 'var(--text-primary, #0F172A)' }}>{detailItem.assignedTo}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted, #64748B)' }}>Phòng ban quản lý:</span>
                <span>{detailItem.department}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted, #64748B)' }}>Vị trí lắp đặt:</span>
                <span>{detailItem.location}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted, #64748B)' }}>Nhà cung cấp:</span>
                <span>{detailItem.supplier}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted, #64748B)' }}>Ngày đưa vào sử dụng:</span>
                <span>{detailItem.purchaseDate}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted, #64748B)' }}>Hạn bảo hành:</span>
                <span style={{ color: '#009688' }}>{detailItem.warrantyExpiry}</span>
              </div>
            </div>

            {/* Specs and Notes */}
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', padding: 12, borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)', fontSize: 13 }}>
              <div style={{ color: 'var(--text-primary, #0F172A)', marginBottom: 4 }}>Cấu hình và ghi chú kỹ thuật</div>
              <div style={{ color: 'var(--text-secondary, #475569)' }}>{detailItem.specs || 'Không có ghi chú cấu hình'}</div>
              {detailItem.notes && <div style={{ color: 'var(--text-muted, #64748B)', marginTop: 4, fontStyle: 'italic' }}>* {detailItem.notes}</div>}
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
              <Button
                icon={<PrinterOutlined />}
                onClick={() => {
                  const record = detailItem;
                  const lines = [
                    `Ma tai san: ${record.code}`,
                    `Barcode: ${record.barcode}`,
                    `Ten: ${record.name}`,
                    `Nhom: ${record.category}`,
                    `Model / Seri: ${record.model}`,
                    `Ngay mua: ${record.purchaseDate}`,
                    `Nha cung cap: ${record.supplier}`,
                    `Nguyen gia: ${(Number(record.originalPrice) || 0).toLocaleString('vi-VN')} VND`,
                    `Hao mon luy ke: ${(Number(record.accumulatedDepreciation) || 0).toLocaleString('vi-VN')} VND`,
                    `Gia tri con lai: ${(Number(record.netBookValue) || 0).toLocaleString('vi-VN')} VND`,
                    `Nguoi su dung: ${record.assignedTo}`,
                    `Phong ban: ${record.department}`,
                    `Vi tri: ${record.location}`,
                    `Trang thai: ${record.status}`,
                    `Cau hinh: ${record.specs}`,
                    `Ghi chu: ${record.notes}`,
                  ];
                  downloadFile(`ly_lich_tai_san_${record.code}.pdf`, generateValidPdfBlob('LY LICH TAI SAN', `Ho so ${record.code}`, lines));
                }}
              >
                In phiếu lý lịch tài sản
              </Button>
              <Button
                type="primary"
                icon={<QrcodeOutlined />}
                onClick={() => {
                  setQrTarget(detailItem);
                  setQrModalOpen(true);
                }}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              >
                Tạo tem nhãn Barcode / QR
              </Button>
            </div>

            {/* Hồ sơ liên kết 360 độ trực tiếp từ các phân hệ chính thức */}
            <div style={{ borderTop: '1px solid var(--border-color, #E2E8F0)', paddingTop: 14 }}>
              <Asset360Panel
                asset={{
                  key: detailItem.key,
                  id: (detailItem as any).id || detailItem.key,
                  code: detailItem.code,
                  name: detailItem.name,
                  supplier: detailItem.supplier,
                  supplierId: (detailItem as any).supplierId || (detailItem as any).contactId,
                  department: detailItem.department,
                  orgUnitId: (detailItem as any).orgUnitId,
                  location: detailItem.location,
                  assignedTo: detailItem.assignedTo,
                  assignedEmployeeId: (detailItem as any).assignedEmployeeId || (detailItem as any).employeeId,
                  purchaseDate: detailItem.purchaseDate,
                  invoiceNo: (detailItem as any).invoiceNo,
                }}
              />
            </div>
          </div>
        )}
      </Drawer>

      {/* MODAL: In nhãn Barcode và QR Code tài sản */}
      <Modal
        title="Tem nhãn mã QR và Barcode tài sản"
        open={qrModalOpen}
        onCancel={() => setQrModalOpen(false)}
        footer={null}
        width={420}
      >
        {qrTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, padding: '16px 0' }}>
            <div style={{ width: 280, border: '2px dashed #009688', padding: 16, borderRadius: 6, textAlign: 'center', background: 'var(--bg-surface, #FFFFFF)' }}>
              <div style={{ fontSize: 12, color: '#009688', letterSpacing: 0.5 }}>{companyHeading(company)}</div>
              <div style={{ fontSize: 10, color: 'var(--text-muted, #64748B)', marginBottom: 12 }}>TEM QUẢN LÝ TÀI SẢN</div>

              <div style={{ width: 150, height: 150, margin: '0 auto', background: 'var(--bg-surface, #FFFFFF)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {qrSvg ? <div role="img" aria-label={`QR tài sản ${qrTarget.code}`} style={{ width: 140, height: 140 }} dangerouslySetInnerHTML={{ __html: qrSvg }} /> : <span style={{ color: '#DC2626', fontSize: 12 }}>Mã QR hỗ trợ tối đa 32 byte. Hãy rút gọn mã tài sản.</span>}
              </div>

              <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', marginTop: 10 }}>{qrTarget.name}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Mã TS: {qrTarget.code}</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Bộ phận: {qrTarget.department}</div>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={() => setQrModalOpen(false)}>Đóng</Button>
              <Button type="primary" icon={<PrinterOutlined />} onClick={printAssetTag} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
                In tem nhãn dán
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
