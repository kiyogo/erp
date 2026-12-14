import React, { useState, useEffect } from 'react';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  SkinOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  EyeOutlined,
  CheckOutlined,
  CalendarOutlined,
  UserOutlined,
  InboxOutlined,
  UploadOutlined,
  DeleteOutlined,
  PaperClipOutlined,
  FileTextOutlined,
  UsergroupAddOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Tag, Drawer, Card, Tooltip, Pagination } from '../../custom-ui';
import { exportRowsToXlsx } from '../../utils/fileExporter';
import { collectionsApi, employeesApi, EnterpriseEmployee } from '../../api/endpoints';
import { dataService } from '../../services/dataService';

export interface EnterpriseUniformItem {
  key: string;
  code: string;
  employeeId?: string;
  employeeName: string;
  empCode: string;
  department: string;
  itemType: string;
  size: 'S' | 'M' | 'L' | 'XL' | 'XXL';
  quantity: number;
  requestDate: string;
  deliveryDate?: string;
  receiverSign?: string;
  note?: string;
  batchName?: string;
  batchPeriod?: string;
  status: 'Đã bàn giao' | 'Chờ cấp phát' | 'Chưa thực hiện';
}

export interface ParticipatingEmployee {
  id: string;
  employeeId: string;
  empCode: string;
  name: string;
  department: string;
  position?: string;
  size: 'S' | 'M' | 'L' | 'XL' | 'XXL';
  quantity: number;
}

export interface AttachedDocument {
  id: string;
  name: string;
  size: string;
  uploadedAt: string;
}

export const UniformsModule: React.FC = () => {
  const [data, setData] = useState<EnterpriseUniformItem[]>([]);
  const [employees, setEmployees] = useState<EnterpriseEmployee[]>([]);
  const [deptOptions, setDeptOptions] = useState<Array<{ label: string; value: string }>>([]);
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Modal Thêm đợt cấp phát
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Các trường thông tin chung của đợt cấp phát
  const [batchName, setBatchName] = useState('');
  const [batchPeriod, setBatchPeriod] = useState('Kỳ 1');
  const [batchItemType, setBatchItemType] = useState('Áo Polo Doanh Nghiệp KIYOVN');
  const [batchDepartment, setBatchDepartment] = useState('Tất cả đơn vị');
  const [batchYear, setBatchYear] = useState(String(new Date().getFullYear()));
  const [batchStatus, setBatchStatus] = useState('Chưa thực hiện');

  // Khối Nhân viên tham gia
  const [participatingEmployees, setParticipatingEmployees] = useState<ParticipatingEmployee[]>([]);
  const [participatingPage, setParticipatingPage] = useState(1);
  const [participatingPageSize, setParticipatingPageSize] = useState(10);

  // Khối Tài liệu đính kèm
  const [attachments, setAttachments] = useState<AttachedDocument[]>([]);

  // Modal chọn nhân viên tham gia (phân trang phía máy chủ, chỉ tải trang 1 khi mở)
  const [employeePickerOpen, setEmployeePickerOpen] = useState(false);
  const [selectedPickerKeys, setSelectedPickerKeys] = useState<string[]>([]);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerDept, setPickerDept] = useState('');
  const [pickerRows, setPickerRows] = useState<EnterpriseEmployee[]>([]);
  const [pickerPage, setPickerPage] = useState(1);
  const [pickerPageSize, setPickerPageSize] = useState(10);
  const [pickerTotal, setPickerTotal] = useState(0);
  const [pickerLoading, setPickerLoading] = useState(false);
  const pickerReqRef = React.useRef(0);
  const selectedPickerMapRef = React.useRef<Map<string, EnterpriseEmployee>>(new Map());

  // Drawer xem chi tiết
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedUniform, setSelectedUniform] = useState<EnterpriseUniformItem | null>(null);

  const loadData = async () => {
    try {
      const [res, orgUnits, empRes] = await Promise.all([
        collectionsApi.get<EnterpriseUniformItem>('hr_uniforms', { limit: 500 }),
        dataService.fetchOrgUnitsList(),
        employeesApi.getAll().then((response) => response.data.data || []).catch(() => [] as EnterpriseEmployee[]),
      ]);
      const list = res.data?.data || [];
      setData(list.map((item: any) => ({ ...item, key: item.key || item.id })));
      setDeptOptions(orgUnits.map((u) => ({ label: u, value: u })));

      const loadedEmps = empRes.filter((e: any) => Boolean(e?.id || e?.userId));
      setEmployees(loadedEmps);
    } catch {
      setData([]);
      setEmployees([]);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    if (!employeePickerOpen) return;
    const reqId = ++pickerReqRef.current;
    setPickerLoading(true);
    const timer = setTimeout(() => {
      void employeesApi.getPage({
        page: pickerPage,
        limit: pickerPageSize,
        q: pickerSearch.trim() || undefined,
        department: pickerDept || undefined,
        activeOnly: '1',
      }).then((res) => {
        if (reqId !== pickerReqRef.current) return;
        const rows = (res.data?.data || []).filter((e: any) => Boolean(e?.id || e?.userId));
        setPickerRows(rows);
        setPickerTotal(Number(res.data?.pagination?.total ?? rows.length));
      }).catch(() => {
        if (reqId !== pickerReqRef.current) return;
        setPickerRows([]);
        setPickerTotal(0);
      }).finally(() => {
        if (reqId === pickerReqRef.current) setPickerLoading(false);
      });
    }, pickerSearch ? 250 : 0);
    return () => { clearTimeout(timer); pickerReqRef.current += 1; };
  }, [employeePickerOpen, pickerPage, pickerPageSize, pickerSearch, pickerDept]);

  const totalQuantity = data.reduce((sum, item) => sum + (item.quantity || 0), 0);
  const deliveredCount = data.filter((d) => d.status === 'Đã bàn giao').length;
  const pendingCount = data.filter((d) => d.status === 'Chờ cấp phát' || d.status === 'Chưa thực hiện').length;
  const distinctBatchCount = new Set(data.map((d) => d.batchName).filter(Boolean)).size;

  const handleOpenCreateModal = () => {
    const yearStr = String(new Date().getFullYear());
    setBatchName(`Cấp phát đồng phục đợt Kỳ 1 năm ${yearStr}`);
    setBatchPeriod('Kỳ 1');
    setBatchItemType('Áo Polo Doanh Nghiệp KIYOVN');
    setBatchDepartment('Tất cả đơn vị');
    setBatchYear(yearStr);
    setBatchStatus('Chưa thực hiện');
    setParticipatingEmployees([]);
    setParticipatingPage(1);
    setAttachments([]);
    setModalOpen(true);
  };

  const handleSaveBatch = async () => {
    if (!batchName.trim()) {
      message.warning('Vui lòng nhập tên đợt cấp phát.');
      return;
    }

    setSaving(true);
    try {
      const newItems: EnterpriseUniformItem[] = [];

      if (participatingEmployees.length > 0) {
        const missingId = participatingEmployees.find((emp) => !emp.employeeId);
        if (missingId) {
          message.error(`Nhân sự "${missingId.name}" chưa có mã định danh hệ thống hợp lệ.`);
          setSaving(false);
          return;
        }
        for (const emp of participatingEmployees) {
          const id = `uni-${crypto.randomUUID()}`;
          const item: EnterpriseUniformItem = {
            key: id,
            code: `DP-${batchYear}/${String(data.length + newItems.length + 1).padStart(3, '0')}`,
            employeeId: emp.employeeId,
            employeeName: emp.name,
            empCode: emp.empCode,
            department: emp.department,
            itemType: batchItemType,
            size: emp.size,
            quantity: emp.quantity,
            requestDate: new Date().toISOString().substring(0, 10),
            deliveryDate: new Date(Date.now() + 7 * 86400000).toISOString().substring(0, 10),
            status: batchStatus === 'Đã hoàn thành' ? 'Đã bàn giao' : 'Chờ cấp phát',
            batchName: batchName.trim(),
            batchPeriod,
            note: `Đợt cấp phát: ${batchName.trim()} (${batchPeriod} - Năm ${batchYear})`,
          };
          await collectionsApi.create('hr_uniforms', item, id);
          newItems.push(item);
        }
      } else {
        const id = `uni-batch-${crypto.randomUUID()}`;
        const batchHeader: EnterpriseUniformItem = {
          key: id,
          code: `DP-BATCH/${String(data.length + 1).padStart(3, '0')}`,
          employeeName: `Đợt cấp: ${batchName.trim()}`,
          empCode: 'BATCH-ALL',
          department: batchDepartment,
          itemType: batchItemType,
          size: 'L',
          quantity: 0,
          requestDate: new Date().toISOString().substring(0, 10),
          status: 'Chờ cấp phát',
          batchName: batchName.trim(),
          batchPeriod,
          note: `Đợt cấp phát: ${batchName.trim()} (${batchPeriod} - Năm ${batchYear})`,
        };
        await collectionsApi.create('hr_uniforms', batchHeader, id);
        newItems.push(batchHeader);
      }

      message.success(`Đã lưu đợt cấp phát "${batchName}" thành công.`);
      setModalOpen(false);
      await loadData();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu đợt cấp phát đồng phục.');
    } finally {
      setSaving(false);
    }
  };

  const handleBatchAddEmployees = () => {
    const pool = employees.filter((e) => Boolean(e.id || e.userId));
    const candidates = batchDepartment === 'Tất cả đơn vị'
      ? pool
      : pool.filter(e => (e.department || '').toLowerCase() === batchDepartment.toLowerCase());

    const existingIds = new Set(participatingEmployees.map(e => e.employeeId));
    const toAdd = candidates.filter(e => {
      const canonicalId = String(e.id || e.userId || '');
      return Boolean(canonicalId) && !existingIds.has(canonicalId);
    });

    if (toAdd.length === 0) {
      message.info('Tất cả nhân sự trong đơn vị này đã có trong danh sách tham gia.');
      return;
    }

    const mapped: ParticipatingEmployee[] = toAdd.map(e => {
      const canonicalId = String(e.id || e.userId);
      return {
        id: canonicalId,
        employeeId: canonicalId,
        empCode: e.employeeCode || e.code || '',
        name: e.name || (e as any).fullName || '',
        department: e.department || '',
        position: e.position,
        size: 'L',
        quantity: 2,
      };
    });

    setParticipatingEmployees(prev => [...prev, ...mapped]);
    message.success(`Đã thêm hàng loạt ${mapped.length} nhân viên vào đợt cấp phát.`);
  };

  const handleUploadAttachment = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg';
    input.onchange = (e: any) => {
      const file = e.target.files?.[0];
      if (file) {
        const newDoc: AttachedDocument = {
          id: `att-${crypto.randomUUID()}`,
          name: file.name,
          size: `${(file.size / 1024).toFixed(1)} KB`,
          uploadedAt: new Date().toLocaleDateString('vi-VN'),
        };
        setAttachments(prev => [...prev, newDoc]);
        message.success(`Đã đính kèm tệp: ${file.name}`);
      }
    };
    input.click();
  };

  const removeAttachment = (id: string) => {
    setAttachments(prev => prev.filter(a => a.id !== id));
  };

  const removeParticipatingEmployee = (id: string) => {
    setParticipatingEmployees(prev => prev.filter(e => e.id !== id));
  };

  const updateEmployeeSize = (id: string, size: 'S' | 'M' | 'L' | 'XL' | 'XXL') => {
    setParticipatingEmployees(prev => prev.map(e => e.id === id ? { ...e, size } : e));
  };

  const updateEmployeeQuantity = (id: string, quantity: number) => {
    setParticipatingEmployees(prev => prev.map(e => e.id === id ? { ...e, quantity } : e));
  };

  const confirmSelectEmployees = () => {
    const selected = selectedPickerKeys
      .map((id) => selectedPickerMapRef.current.get(id) || pickerRows.find((e) => String(e.id || e.userId || '') === id) || employees.find((e) => String(e.id || e.userId || '') === id))
      .filter((e): e is EnterpriseEmployee => Boolean(e));

    const existingIds = new Set(participatingEmployees.map(e => e.employeeId));
    const toAdd = selected.filter(e => !existingIds.has(String(e.id || e.userId || '')));

    const mapped: ParticipatingEmployee[] = toAdd.map(e => {
      const canonicalId = String(e.id || e.userId);
      return {
        id: canonicalId,
        employeeId: canonicalId,
        empCode: e.employeeCode || e.code || '',
        name: e.name || (e as any).fullName || '',
        department: e.department || '',
        position: e.position,
        size: 'L',
        quantity: 2,
      };
    });

    setParticipatingEmployees(prev => [...prev, ...mapped]);
    setEmployeePickerOpen(false);
    setSelectedPickerKeys([]);
    if (mapped.length > 0) {
      message.success(`Đã thêm ${mapped.length} nhân viên vào đợt cấp phát.`);
    }
  };

  const handleHandover = async (record: EnterpriseUniformItem) => {
    try {
      await collectionsApi.update('hr_uniforms', record.key, {
        status: 'Đã bàn giao',
        deliveryDate: new Date().toISOString().substring(0, 10),
        receiverSign: `Xác nhận nhận đủ ${record.quantity} bộ trang phục`,
      });
      message.success(`Đã xác nhận bàn giao đồng phục cho ${record.employeeName}`);
      await loadData();
    } catch {
      message.error('Không thể cập nhật trạng thái bàn giao.');
    }
  };

  const filteredData = data.filter((item) => {
    const matchStatus = statusFilter === 'all' || item.status === statusFilter;
    const matchSearch =
      (item.code || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.employeeName || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.department || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.itemType || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.batchName || '').toLowerCase().includes(searchText.toLowerCase());

    return matchStatus && matchSearch;
  });

  const columns = [
    {
      title: 'Mã phiếu',
      dataIndex: 'code',
      key: 'code',
      width: 140,
      render: (code: string) => <span style={{ color: '#009688' }}>{code}</span>,
    },
    {
      title: 'Nhân sự tiếp nhận, đợt cấp',
      key: 'employeeName',
      render: (_: any, record: EnterpriseUniformItem) => (
        <div>
          <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14 }}>{record.employeeName}</div>
          <div style={{ fontSize: 12, color: '#009688' }}>
            Mã: <code>{record.empCode || '-'}</code>{record.department ? ` · ${record.department}` : ''}
          </div>
          {record.batchName && (
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
              Đợt: <span>{record.batchName}</span> ({record.batchPeriod || 'Kỳ 1'})
            </div>
          )}
        </div>
      ),
    },
    {
      title: 'Loại trang phục',
      dataIndex: 'itemType',
      key: 'itemType',
      render: (item: string) => (
        <span style={{ color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <SkinOutlined style={{ color: '#009688', fontSize: 15 }} />
          {item}
        </span>
      ),
    },
    {
      title: 'Kích cỡ, số lượng',
      key: 'size',
      width: 160,
      render: (_: any, record: EnterpriseUniformItem) => (
        <div>
          <Tag color="geekblue">Size {record.size}</Tag>
          <span style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', marginLeft: 4 }}>
            {record.quantity} Bộ
          </span>
        </div>
      ),
    },
    {
      title: 'Ngày yêu cầu, bàn giao',
      key: 'dates',
      width: 180,
      render: (_: any, record: EnterpriseUniformItem) => (
        <div>
          <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>
            <CalendarOutlined /> {record.requestDate}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
            Hẹn giao: {record.deliveryDate || 'Đang may đo'}
          </div>
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 140,
      render: (status: string) => (
        <Tag color={status === 'Đã bàn giao' ? 'success' : status === 'Chờ cấp phát' ? 'warning' : 'default'}>
          {status}
        </Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 195,
      render: (_: any, record: EnterpriseUniformItem) => (
        <div style={{ display: 'flex', gap: 6 }}>
          <Button
            icon={<EyeOutlined />}
            onClick={() => {
              setSelectedUniform(record);
              setDrawerOpen(true);
            }}
          >
            Chi tiết
          </Button>
          {record.status === 'Chờ cấp phát' && (
            <Button
              type="primary"
              icon={<CheckOutlined />}
              onClick={() => handleHandover(record)}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            >
              Giao đồ
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {/* 4 KPI Metric Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tổng trang phục đăng ký cấp phát</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>
            {totalQuantity} Bộ trang phục
          </div>
          <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>Tổng hợp từ các phiếu đăng ký trong hệ thống</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Đã bàn giao cho nhân viên</div>
          <div style={{ fontSize: 22, color: '#16A34A', marginTop: 4 }}>
            {deliveredCount} Phiếu ({data.length ? Math.round((deliveredCount / data.length) * 100) : 0}%)
          </div>
          <div style={{ fontSize: 12, color: '#16A34A', marginTop: 2 }}>Có ký nhận trực tiếp tại kho Hành chính</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Đang chờ bàn giao / May đo</div>
          <div style={{ fontSize: 22, color: '#D97706', marginTop: 4 }}>
            {pendingCount} Phiếu cấp
          </div>
          <div style={{ fontSize: 12, color: '#D97706', marginTop: 2 }}>Dự kiến giao đúng theo kế hoạch đợt</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Số đợt cấp phát đã tạo</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>
            {distinctBatchCount} Đợt
          </div>
          <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>Thống kê thực tế theo dữ liệu đợt cấp phát</div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: 'Tất cả phiếu' },
            { key: 'Đã bàn giao', label: 'Đã bàn giao', icon: <CheckCircleOutlined style={{ color: '#10B981' }} /> },
            { key: 'Chờ cấp phát', label: 'Chờ cấp phát', icon: <ClockCircleOutlined style={{ color: '#F59E0B' }} /> },
          ].map((tab) => (
            <Button
              key={tab.key}
              onClick={() => setStatusFilter(tab.key)}
              style={{
                height: 32,
                backgroundColor: statusFilter === tab.key ? '#E0F2F1' : '#FFFFFF',
                borderColor: statusFilter === tab.key ? '#009688' : '#CBD5E1',
                color: statusFilter === tab.key ? '#00796B' : '#475569',
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm theo tên nhân viên, phòng ban, đợt cấp phát..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 280, height: 32 }}
            allowClear
          />

          <Button
            icon={<DownloadOutlined />}
            onClick={() => { if (!filteredData.length) { message.warning('Không có phiếu cấp phát để xuất.'); return; } const count = exportRowsToXlsx('Cap_phat_dong_phuc', [{ title: 'Mã phiếu', dataIndex: 'code' }, { title: 'Nhân viên', dataIndex: 'employeeName' }, { title: 'Mã nhân viên', dataIndex: 'empCode' }, { title: 'Phòng ban', dataIndex: 'department' }, { title: 'Loại đồng phục', dataIndex: 'itemType' }, { title: 'Kích cỡ', dataIndex: 'size' }, { title: 'Số lượng', dataIndex: 'quantity' }, { title: 'Ngày đề nghị', dataIndex: 'requestDate' }, { title: 'Ngày giao', dataIndex: 'deliveryDate' }, { title: 'Đợt', dataIndex: 'batchName' }, { title: 'Trạng thái', dataIndex: 'status' }, { title: 'Ghi chú', dataIndex: 'note' }], filteredData); message.success(`Đã xuất ${count} phiếu cấp phát ra tệp Excel.`); }}
            style={{ height: 32 }}
          >
            Xuất Excel
          </Button>

          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={handleOpenCreateModal}
            style={{ backgroundColor: '#009688', borderColor: '#009688', height: 32 }}
          >
            Thêm đợt cấp phát
          </Button>
        </div>
      </div>

      {/* Main Table */}
      <div className="transparent-table-card">
        <KTable dataSource={filteredData} columns={columns} pagination={{ pageSize: 8 }} />
      </div>

      {/* MODAL GIAO DIỆN CHÍNH: Thêm đợt cấp phát đồng phục */}
      <Modal
        title="Thêm đợt cấp phát"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={1080}
        style={{ top: 25, maxWidth: '96vw' }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* KHỐI 1: THÔNG TIN CHUNG VỀ ĐỢT CẤP PHÁT */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 14 }}>
            {/* Tên đợt cấp phát */}
            <div>
              <label style={{ display: 'block', fontSize: 14, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>
                Tên đợt cấp phát <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <Input
                placeholder="Nhập tên đợt cấp phát..."
                value={batchName}
                onChange={e => setBatchName(e.target.value)}
                style={{ width: '100%', height: 32 }}
              />
            </div>

            {/* Kỳ */}
            <div>
              <label style={{ display: 'block', fontSize: 14, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>
                Kỳ <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <Select
                value={batchPeriod}
                onChange={val => setBatchPeriod(val)}
                style={{ width: '100%', height: 32 }}
                options={[
                  { label: 'Kỳ 1', value: 'Kỳ 1' },
                  { label: 'Kỳ 2', value: 'Kỳ 2' },
                  { label: 'Tháng 10/2026', value: 'Tháng 10/2026' },
                  { label: 'Quý 4/2026', value: 'Quý 4/2026' },
                  { label: 'Đợt tân tuyển hội nhập', value: 'Đợt tân tuyển hội nhập' },
                ]}
              />
            </div>

            {/* Đồng phục cấp phát */}
            <div>
              <label style={{ display: 'block', fontSize: 14, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>
                Đồng phục cấp phát <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <Select
                value={batchItemType}
                onChange={val => setBatchItemType(val)}
                style={{ width: '100%', height: 32 }}
                options={[
                  { label: 'Áo Polo Doanh Nghiệp KIYOVN', value: 'Áo Polo Doanh Nghiệp KIYOVN' },
                  { label: 'Áo Sơ Mi và Vest Đồng Phục Công Sở', value: 'Áo Sơ Mi và Vest Đồng Phục' },
                  { label: 'Áo Hoodie và Polo Kỹ Thuật', value: 'Áo Hoodie và Polo Kỹ Thuật' },
                  { label: 'Thẻ tên và Dây đeo nhận diện', value: 'Thẻ tên và Dây đeo nhận diện' },
                ]}
              />
            </div>

            {/* Đơn vị áp dụng */}
            <div>
              <label style={{ display: 'block', fontSize: 14, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>
                Đơn vị áp dụng <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <Select
                value={batchDepartment}
                onChange={val => setBatchDepartment(val)}
                style={{ width: '100%', height: 32 }}
                options={[
                  { label: 'Tất cả đơn vị', value: 'Tất cả đơn vị' },
                  ...deptOptions,
                ]}
              />
            </div>

            {/* Năm */}
            <div>
              <label style={{ display: 'block', fontSize: 14, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>
                Năm <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <Input
                value={batchYear}
                onChange={e => setBatchYear(e.target.value)}
                placeholder="2026"
                style={{ width: '100%', height: 32 }}
              />
            </div>

            {/* Trạng thái */}
            <div>
              <label style={{ display: 'block', fontSize: 14, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>
                Trạng thái <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <Select
                value={batchStatus}
                onChange={val => setBatchStatus(val)}
                style={{ width: '100%', height: 32 }}
                options={[
                  { label: 'Chưa thực hiện', value: 'Chưa thực hiện' },
                  { label: 'Đang cấp phát', value: 'Đang cấp phát' },
                  { label: 'Đã hoàn thành', value: 'Đã hoàn thành' },
                ]}
              />
            </div>
          </div>

          {/* KHỐI 2: NHÂN VIÊN THAM GIA */}
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>
                Nhân viên tham gia {participatingEmployees.length > 0 && `(${participatingEmployees.length})`}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <Button
                  icon={<PlusOutlined />}
                  onClick={() => {
                    setSelectedPickerKeys([]);
                    selectedPickerMapRef.current.clear();
                    setPickerSearch('');
                    setPickerDept('');
                    setPickerPage(1);
                    setEmployeePickerOpen(true);
                  }}
                  style={{ color: '#009688', borderColor: '#009688', height: 32 }}
                >
                  Thêm
                </Button>
                <Button
                  icon={<UsergroupAddOutlined />}
                  onClick={handleBatchAddEmployees}
                  style={{ height: 32 }}
                >
                  Thêm hàng loạt
                </Button>
              </div>
            </div>

            {/* Nội dung danh sách nhân viên tham gia */}
            {participatingEmployees.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '32px 0', color: '#94A3B8' }}>
                <div style={{ width: 68, height: 68, borderRadius: '50%', background: '#E0F2F1', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}>
                  <SearchOutlined style={{ fontSize: 30, color: '#009688' }} />
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Chưa có dữ liệu</div>
              </div>
            ) : (
              <div>
                <div style={{ maxHeight: 320, overflowY: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr style={{ background: 'var(--bg-subtle, #F8FAFC)', borderBottom: '1px solid var(--border-color, #E2E8F0)', textAlign: 'left', color: 'var(--text-secondary, #475569)' }}>
                        <th style={{ padding: '8px 12px', width: 45, textAlign: 'center' }}>STT</th>
                        <th style={{ padding: '8px 12px', width: 120 }}>Mã NV</th>
                        <th style={{ padding: '8px 12px', width: 180 }}>Họ và tên</th>
                        <th style={{ padding: '8px 12px' }}>Đơn vị</th>
                        <th style={{ padding: '8px 12px', width: 100 }}>Kích cỡ</th>
                        <th style={{ padding: '8px 12px', width: 90 }}>Số lượng</th>
                        <th style={{ padding: '8px 12px', width: 48, textAlign: 'center' }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const safeTotalPages = Math.max(1, Math.ceil(participatingEmployees.length / participatingPageSize));
                        const safePage = Math.min(participatingPage, safeTotalPages);
                        const startIdx = (safePage - 1) * participatingPageSize;
                        return participatingEmployees.slice(startIdx, startIdx + participatingPageSize).map((emp, idx) => (
                          <tr key={emp.id} style={{ borderBottom: '1px solid var(--border-color, #E2E8F0)' }}>
                            <td style={{ padding: '8px 12px', color: 'var(--text-muted, #64748B)', textAlign: 'center', verticalAlign: 'middle' }}>{startIdx + idx + 1}</td>
                            <td style={{ padding: '8px 12px', color: '#009688', verticalAlign: 'middle' }}>{emp.empCode}</td>
                            <td style={{ padding: '8px 12px', color: 'var(--text-primary, #0F172A)', verticalAlign: 'middle' }}>{emp.name}</td>
                            <td style={{ padding: '8px 12px', color: 'var(--text-muted, #64748B)', verticalAlign: 'middle' }}>{emp.department}</td>
                            <td style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                              <Select
                                value={emp.size}
                                onChange={val => updateEmployeeSize(emp.id, val)}
                                options={[
                                  { label: 'S', value: 'S' },
                                  { label: 'M', value: 'M' },
                                  { label: 'L', value: 'L' },
                                  { label: 'XL', value: 'XL' },
                                  { label: 'XXL', value: 'XXL' },
                                ]}
                                style={{ width: 85, height: 32 }}
                              />
                            </td>
                            <td style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                              <Input
                                type="number"
                                min={1}
                                max={10}
                                value={emp.quantity}
                                onChange={e => updateEmployeeQuantity(emp.id, Number(e.target.value) || 1)}
                                style={{ width: 65, height: 32 }}
                              />
                            </td>
                            <td style={{ padding: '8px 12px', textAlign: 'center', verticalAlign: 'middle' }}>
                              <Button
                                type="text"
                                danger
                                icon={<DeleteOutlined style={{ fontSize: 16, color: '#EF4444' }} />}
                                onClick={() => removeParticipatingEmployee(emp.id)}
                                title="Xóa nhân viên"
                                aria-label="Xóa"
                                style={{
                                  width: 32,
                                  height: 32,
                                  minWidth: 32,
                                  padding: 0,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  border: 'none',
                                  background: 'transparent',
                                  color: '#EF4444',
                                  cursor: 'pointer',
                                }}
                              />
                            </td>
                          </tr>
                        ));
                      })()}
                    </tbody>
                  </table>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                  <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng {participatingEmployees.length} nhân viên</span>
                  <Pagination
                    current={Math.min(participatingPage, Math.max(1, Math.ceil(participatingEmployees.length / participatingPageSize)))}
                    pageSize={participatingPageSize}
                    total={participatingEmployees.length}
                    showSizeChanger
                    onChange={(page, pageSize) => {
                      setParticipatingPage(page);
                      setParticipatingPageSize(pageSize);
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* KHỐI 3: TÀI LIỆU ĐÍNH KÈM */}
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>
                Tài liệu đính kèm {attachments.length > 0 && `(${attachments.length})`}
              </div>
              <Button
                icon={<PlusOutlined />}
                onClick={handleUploadAttachment}
                style={{ color: '#009688', borderColor: '#009688', height: 32 }}
              >
                Thêm
              </Button>
            </div>

            {/* Nội dung danh sách tài liệu */}
            {attachments.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '24px 0', color: '#94A3B8' }}>
                <div style={{ width: 56, height: 56, borderRadius: '50%', background: '#E0F2F1', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                  <PaperClipOutlined style={{ fontSize: 24, color: '#009688' }} />
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Chưa có dữ liệu</div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {attachments.map(att => (
                  <div key={att.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 12px', background: 'var(--bg-surface, #FFFFFF)', borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)', fontSize: 13 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <FileTextOutlined style={{ color: '#009688' }} />
                      <span style={{ color: 'var(--text-primary, #0F172A)' }}>{att.name}</span>
                      <span style={{ color: '#94A3B8', fontSize: 12 }}>({att.size})</span>
                    </div>
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined style={{ fontSize: 16, color: '#EF4444' }} />}
                      onClick={() => removeAttachment(att.id)}
                      title="Xóa tài liệu"
                      aria-label="Xóa tài liệu"
                      style={{
                        width: 32,
                        height: 32,
                        minWidth: 32,
                        padding: 0,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: 'none',
                        background: 'transparent',
                        color: '#EF4444',
                        cursor: 'pointer',
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* CHÂN DIALOG (FOOTER) */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 6 }}>
            <Button onClick={() => setModalOpen(false)} style={{ height: 32 }}>
              Hủy
            </Button>
            <Button
              type="primary"
              onClick={handleSaveBatch}
              loading={saving}
              style={{ backgroundColor: '#009688', borderColor: '#009688', height: 32 }}
            >
              Lưu
            </Button>
          </div>
        </div>
      </Modal>

      {/* MODAL PHỤ: Chọn nhân viên tham gia */}
      <Modal
        title="Chọn nhân viên tham gia đợt cấp phát"
        open={employeePickerOpen}
        onCancel={() => setEmployeePickerOpen(false)}
        footer={null}
        width={840}
        style={{ top: 40, maxWidth: '95vw' }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <Input
              prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
              placeholder="Tìm kiếm nhân viên..."
              value={pickerSearch}
              onChange={e => { setPickerSearch(e.target.value); setPickerPage(1); }}
              style={{ flex: 1, minWidth: 200, height: 32 }}
              allowClear
            />
            <Select
              placeholder="Tất cả đơn vị"
              value={pickerDept || undefined}
              onChange={val => { setPickerDept(val || ''); setPickerPage(1); }}
              allowClear
              style={{ width: 200, height: 32 }}
              options={[{ label: 'Tất cả đơn vị', value: '' }, ...deptOptions]}
            />
          </div>

          <div>
            <KTable
              loading={pickerLoading}
              dataSource={pickerRows}
              rowKey={(r: any) => String(r.id || r.userId || '')}
              pagination={{
                current: pickerPage,
                pageSize: pickerPageSize,
                total: pickerTotal,
                showSizeChanger: true,
                onChange: (page, size) => {
                  setPickerPage(size !== pickerPageSize ? 1 : page);
                  setPickerPageSize(size);
                },
              }}
              disableCache
              rowSelection={{
                selectedRowKeys: selectedPickerKeys,
                onChange: (keys: any, rows: any[]) => {
                  for (const r of rows || []) {
                    const k = String(r.id || r.userId || '');
                    if (k) selectedPickerMapRef.current.set(k, r);
                  }
                  setSelectedPickerKeys(keys);
                },
                columnWidth: 36,
              }}
              onRow={(record: any) => {
                const key = String(record.id || record.userId || '');
                return {
                  onClick: (e: React.MouseEvent) => {
                    if ((e.target as HTMLElement).closest('.ant-table-selection-column')) return;
                    if (!key) return;
                    selectedPickerMapRef.current.set(key, record);
                    setSelectedPickerKeys(prev =>
                      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
                    );
                  },
                  style: { cursor: 'pointer' },
                };
              }}
              columns={[
                {
                  title: 'Mã NV',
                  dataIndex: 'employeeCode',
                  key: 'code',
                  width: 120,
                  render: (_: any, r: any) => <span style={{ color: '#009688' }}>{r.employeeCode || r.code || '-'}</span>,
                },
                {
                  title: 'Họ và tên',
                  dataIndex: 'name',
                  key: 'name',
                  render: (_: any, r: any) => <span>{r.name || r.fullName}</span>,
                },
                {
                  title: 'Phòng ban',
                  dataIndex: 'department',
                  key: 'department',
                  render: (_: any, r: any) => r.department || '-',
                },
                {
                  title: 'Chức danh',
                  dataIndex: 'position',
                  key: 'position',
                  render: (_: any, r: any) => r.position || '-',
                },
              ]}
              enableFloatingActionBar={false}
              enableColumnResizing={false}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6 }}>
            <div style={{ fontSize: 14, color: 'var(--text-muted, #64748B)' }}>
              Đã chọn: <span>{selectedPickerKeys.length}</span> nhân sự
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={() => setEmployeePickerOpen(false)} style={{ height: 32 }}>Hủy</Button>
              <Button
                type="primary"
                onClick={confirmSelectEmployees}
                disabled={selectedPickerKeys.length === 0}
                style={{ backgroundColor: '#009688', borderColor: '#009688', height: 32 }}
              >
                Xác nhận
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      {/* DRAWER: Chi Tiết Phiếu Bàn Giao */}
      <Drawer
        title="Chi tiết phiếu cấp đồng phục và biên bản bàn giao"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={540}
      >
        {selectedUniform && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', padding: 16, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: 13, color: '#009688' }}>{selectedUniform.code}</div>
                  <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
                    {selectedUniform.employeeName}
                  </div>
                </div>
                <Tag color={selectedUniform.status === 'Đã bàn giao' ? 'success' : selectedUniform.status === 'Chờ cấp phát' ? 'warning' : 'default'}>
                  {selectedUniform.status}
                </Tag>
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                Phòng ban: <span>{selectedUniform.department || '-'}</span> · Mã: <code>{selectedUniform.empCode || '-'}</code>
              </div>
              {selectedUniform.batchName && (
                <div style={{ fontSize: 13, color: '#009688', marginTop: 4 }}>
                  Đợt cấp phát: {selectedUniform.batchName} ({selectedUniform.batchPeriod || 'Kỳ 1'})
                </div>
              )}
            </div>

            {/* Item Details */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)', marginBottom: 8 }}>
                Thông tin trang phục đăng ký:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Loại trang phục:</span>
                  <span>{selectedUniform.itemType}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Kích cỡ:</span>
                  <Tag color="geekblue">Size {selectedUniform.size}</Tag>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Số lượng định mức:</span>
                  <span>{selectedUniform.quantity} Bộ</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Ngày lập phiếu yêu cầu:</span>
                  <span>{selectedUniform.requestDate}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Ngày bàn giao thực tế:</span>
                  <span>{selectedUniform.deliveryDate || 'Chờ nhận tại kho'}</span>
                </div>
              </div>
            </div>

            {/* Handover Signature */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14, background: '#F0FDF4' }}>
              <div style={{ fontSize: 14, color: '#166534', marginBottom: 4 }}>
                Xác nhận của người nhận:
              </div>
              <div style={{ fontSize: 13, color: '#15803D', fontStyle: 'italic' }}>
                "{selectedUniform.receiverSign || 'Chưa ký nhận bàn giao đồ'}"
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
