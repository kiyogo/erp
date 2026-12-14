import React, { useState, useEffect } from 'react';
import {
  LaptopOutlined,
  DownloadOutlined,
  ToolOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  SearchOutlined,
  PrinterOutlined,
  EyeOutlined,
  BarcodeOutlined,
  DesktopOutlined,
  ApiOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Tag, Drawer, Card, Tooltip } from '../../custom-ui';
import { exportRecordToPdf, exportRowsToXlsx } from '../../utils/fileExporter';
import { dataService } from '../../services/dataService';
import { employeeAssetsApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';

export const EmployeeAssetsModule: React.FC = () => {
  const { user } = useAuth();
  const [assets, setAssets] = useState<any[]>([]);
  const [searchText, setSearchText] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'it' | 'accessory'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<any | null>(null);
  const [form] = Form.useForm();

  // Tài sản lấy từ các biên bản cấp phát đã được xác nhận bàn giao cho chính nhân viên.
  const loadData = async () => {
    try {
      const response = await employeeAssetsApi.list();
      setAssets(response.data.data || []);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không tải được danh sách tài sản được bàn giao.');
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  // Yêu cầu hỗ trợ về tài sản được lưu thành ticket để bộ phận IT tiếp nhận ở màn hình Ticket.
  const handleRequestAction = async (values: any) => {
    if (!selectedAsset) return;
    const code = `TS-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    try {
      await dataService.addTicket({
        code,
        title: `${values.actionType} tài sản ${selectedAsset.code}`,
        description: `${values.note}\nTài sản: ${selectedAsset.code} - ${selectedAsset.name}${selectedAsset.serial ? ` (serial ${selectedAsset.serial})` : ''}`,
        requester: user?.name || '',
        department: String(dataService.getEmployeeProfile()?.department || ''),
        priority: 'Trung bình',
        status: 'Mới tạo',
        createdDate: new Date().toISOString(),
      });
      message.success(`Đã gửi yêu cầu ${values.actionType} cho tài sản ${selectedAsset.name}. Mã ticket: ${code}.`);
      setModalOpen(false);
      form.resetFields();
      setSelectedAsset(null);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không gửi được yêu cầu hỗ trợ.');
    }
  };

  const totalCount = assets.length;
  const inUseCount = assets.filter((a) => a.status === 'Đang sử dụng' || !a.status).length;

  const filteredAssets = assets.filter((a) => {
    let matchTab = true;
    if (filterTab === 'it') {
      matchTab = (a.category || '').toLowerCase().includes('laptop') || (a.category || '').toLowerCase().includes('máy tính');
    } else if (filterTab === 'accessory') {
      matchTab = !(a.category || '').toLowerCase().includes('laptop') && !(a.category || '').toLowerCase().includes('máy tính');
    }

    const matchSearch =
      (a.name || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (a.code || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (a.serial || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (a.category || '').toLowerCase().includes(searchText.toLowerCase());

    return matchTab && matchSearch;
  });

  const columns = [
    {
      title: 'Mã tài sản',
      dataIndex: 'code',
      key: 'code',
      width: 130,
      render: (c: string) => (
        <span style={{ fontWeight: 400, color: '#009688', fontFamily: 'monospace' }}>
          {c}
        </span>
      ),
    },
    {
      title: 'Tên tài sản và Cấu hình',
      dataIndex: 'name',
      key: 'name',
      render: (n: string, record: any) => (
        <div>
          <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)', fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
            <LaptopOutlined style={{ color: '#009688' }} /> {n}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Phân loại: <span>{record.category}</span></div>
        </div>
      ),
    },
    {
      title: 'Số Serial / Service Tag',
      dataIndex: 'serial',
      key: 'serial',
      width: 170,
      render: (s: string) => (
        <span style={{ color: '#009688', fontWeight: 400, fontSize: 12.5, fontFamily: 'monospace' }}>
          {s}
        </span>
      ),
    },
    {
      title: 'Ngày bàn giao',
      dataIndex: 'handoverDate',
      key: 'handoverDate',
      width: 130,
      render: (d: string) => <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 12.5 }}>{d}</span>,
    },
    {
      title: 'Tình trạng thực tế',
      dataIndex: 'condition',
      key: 'condition',
      width: 140,
      render: (c: string) => (
        <Tag color="success">
          {c || 'Hoạt động tốt'}
        </Tag>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (s: string) => (
        <Tag color={s === 'Đang sử dụng' ? 'processing' : 'default'}>
          {s || 'Đang sử dụng'}
        </Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 190,
      render: (_: any, record: any) => (
        <div style={{ display: 'flex', gap: 6 }}>
          <Button
            icon={<EyeOutlined />}
            onClick={() => {
              setSelectedAsset(record);
              setDrawerOpen(true);
            }}
          >
            Chi tiết
          </Button>
          <Button
            icon={<ToolOutlined />}
            onClick={() => {
              setSelectedAsset(record);
              form.setFieldsValue({
                assetName: record.name,
                serial: record.serial,
                actionType: 'Bảo trì sửa chữa',
              });
              setModalOpen(true);
            }}
          >
            Báo lỗi IT
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {/* 4 KPI Metric Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Thiết bị được bàn giao</div>
          <div style={{ fontSize: 24, color: '#009688', marginTop: 4 }}>
            {totalCount} thiết bị
          </div>
          <div style={{ fontSize: 11.5, color: '#009688', marginTop: 2 }}>Theo biên bản cấp phát đã xác nhận</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Đang sử dụng</div>
          <div style={{ fontSize: 24, color: '#16A34A', marginTop: 4 }}>
            {inUseCount} / {totalCount} thiết bị
          </div>
          <div style={{ fontSize: 11.5, color: '#16A34A', marginTop: 2 }}>Trạng thái đang hoạt động</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Có mã serial quản lý</div>
          <div style={{ fontSize: 24, color: '#7C3AED', marginTop: 4 }}>
            {assets.filter((item) => Boolean(item.serial)).length} thiết bị
          </div>
          <div style={{ fontSize: 11.5, color: '#7C3AED', marginTop: 2 }}>Định danh theo hồ sơ tài sản</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Bảo trì hoặc sửa chữa</div>
          <div style={{ fontSize: 24, color: '#009688', marginTop: 4 }}>
            {assets.filter((item) => item.status && item.status !== 'Đang sử dụng').length} thiết bị
          </div>
          <div style={{ fontSize: 11.5, color: '#009688', marginTop: 2 }}>Theo trạng thái thiết bị hiện tại</div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: 'Tất cả thiết bị' },
            { key: 'it', label: 'Máy tính & Màn hình', icon: <LaptopOutlined style={{ color: '#3B82F6' }} /> },
            { key: 'accessory', label: 'Phụ kiện & Ngoại vi', icon: <ApiOutlined style={{ color: 'var(--text-muted, #64748B)' }} /> },
          ].map((tab) => (
            <Button
              key={tab.key}
              onClick={() => setFilterTab(tab.key as any)}
              style={{
                backgroundColor: filterTab === tab.key ? '#E0F2F1' : '#FFFFFF',
                borderColor: filterTab === tab.key ? '#009688' : '#CBD5E1',
                color: filterTab === tab.key ? '#00796B' : '#475569',
                fontWeight: 400,
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm theo mã TS, tên thiết bị, serial..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 280 }}
            allowClear
          />

          <Button icon={<ReloadOutlined />} onClick={loadData}>
            Làm mới
          </Button>

          <Button
            icon={<PrinterOutlined />}
            onClick={() => { if (!filteredAssets.length) { message.warning('Bạn chưa có tài sản được bàn giao.'); return; } exportRecordToPdf('Bien_ban_ban_giao_tai_san_ca_nhan', 'BIEN BAN BAN GIAO TAI SAN CA NHAN', filteredAssets.map((asset, index): [string, string] => [`Tài sản ${index + 1}`, `${asset.code} ${asset.name} | serial ${asset.serial || '-'} | bàn giao ${asset.handoverDate || '-'} | ${asset.condition || '-'} | ${asset.status || 'Đang sử dụng'}`])); }}
          >
            In Biên Bản (A4)
          </Button>

          <Button
            type="primary"
            icon={<DownloadOutlined />}
            onClick={() => { if (!filteredAssets.length) { message.warning('Bạn chưa có tài sản được bàn giao.'); return; } const count = exportRowsToXlsx('Tai_san_ca_nhan', [{ title: 'Mã tài sản', dataIndex: 'code' }, { title: 'Tên tài sản', dataIndex: 'name' }, { title: 'Số serial', dataIndex: 'serial' }, { title: 'Ngày bàn giao', dataIndex: 'handoverDate' }, { title: 'Tình trạng thực tế', dataIndex: 'condition' }, { title: 'Trạng thái', dataIndex: 'status' }], filteredAssets); message.success(`Đã xuất ${count} tài sản ra tệp Excel.`); }}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Xuất Excel
          </Button>
        </div>
      </div>

      {/* Assets Table */}
      <div className="transparent-table-card">
        <KTable
          dataSource={filteredAssets}
          columns={columns}
          rowKey="key"
          pagination={{ pageSize: 8 }}
        />
      </div>

      {/* Modal Yêu cầu bảo trì / báo hỏng / đổi trả */}
      <Modal
        title={selectedAsset ? `Yêu Cầu Hỗ Trợ Kỹ Thuật - ${selectedAsset.code}` : 'Yêu Cầu Thiết Bị'}
        open={modalOpen}
        onCancel={() => {
          setModalOpen(false);
          setSelectedAsset(null);
        }}
        footer={null}
        width={520}
      >
        <Form form={form} layout="vertical" onFinish={handleRequestAction} style={{ marginTop: 14 }}>
          <Form.Item name="assetName" label="Tên thiết bị">
            <Input disabled />
          </Form.Item>
          <Form.Item name="serial" label="Số Serial">
            <Input disabled />
          </Form.Item>
          <Form.Item name="actionType" label="Loại yêu cầu" rules={[{ required: true }]}>
            <Select
              options={[
                { label: 'Bảo trì / Sửa chữa phần cứng', value: 'Bảo trì sửa chữa' },
                { label: 'Đổi mới thiết bị do xuống cấp', value: 'Đổi mới thiết bị' },
                { label: 'Nâng cấp cấu hình', value: 'Nâng cấp cấu hình' },
                { label: 'Bàn giao hoàn trả lại công ty', value: 'Hoàn trả lại công ty' },
              ]}
            />
          </Form.Item>
          <Form.Item name="note" label="Mô tả tình trạng lỗi / Lý do yêu cầu" rules={[{ required: true, message: 'Vui lòng nhập mô tả chi tiết' }]}>
            <Input.TextArea rows={3} placeholder="Mô tả cụ thể hiện tượng lỗi, hỏng hóc hoặc lý do cần nâng cấp..." />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Gửi yêu cầu IT
            </Button>
          </div>
        </Form>
      </Modal>

      {/* DRAWER: Chi tiết tài sản bàn giao */}
      <Drawer
        title="Hồ Sơ Thiết Bị Bàn Giao Cá Nhân"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={540}
      >
        {selectedAsset && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: 'var(--bg-subtle, #F8FAFC)', padding: 16, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ fontSize: 13, color: '#009688', fontWeight: 400 }}>MÃ ĐỊNH DANH: {selectedAsset.code}</div>
              <div style={{ fontSize: 17, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
                {selectedAsset.name}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                Phân nhóm: <span>{selectedAsset.category}</span> · Serial: <span>{selectedAsset.serial}</span>
              </div>
            </div>

            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', marginBottom: 10 }}>
                Thông tin quản trị và bàn giao:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Ngày bàn giao:</span>
                  <span style={{ color: 'var(--text-primary, #0F172A)' }}>{selectedAsset.handoverDate || 'Chưa cập nhật'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Tình trạng vật lý:</span>
                  <span style={{ color: '#16A34A' }}>{selectedAsset.condition || 'Đang sử dụng'}</span>
                </div>
                {selectedAsset.warranty ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted, #64748B)' }}>Bảo hành:</span>
                    <span style={{ color: '#009688' }}>{selectedAsset.warranty}</span>
                  </div>
                ) : null}
                {selectedAsset.department ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted, #64748B)' }}>Đơn vị quản lý:</span>
                    <span style={{ color: 'var(--text-primary, #0F172A)' }}>{selectedAsset.department}</span>
                  </div>
                ) : null}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
              <Button
                type="primary"
                style={{ flex: 1, backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => {
                  setDrawerOpen(false);
                  form.setFieldsValue({
                    assetName: selectedAsset.name,
                    serial: selectedAsset.serial,
                    actionType: 'Bảo trì sửa chữa',
                  });
                  setModalOpen(true);
                }}
              >
                Gửi Yêu Cầu Hỗ Trợ IT
              </Button>
              <Button
                icon={<PrinterOutlined />}
                onClick={() => exportRecordToPdf(`Bien_ban_ban_giao_${selectedAsset.code}`, `BIEN BAN BAN GIAO THIET BI ${selectedAsset.code}`, [['Tên tài sản', selectedAsset.name], ['Số serial', selectedAsset.serial], ['Ngày bàn giao', selectedAsset.handoverDate], ['Tình trạng thực tế', selectedAsset.condition], ['Trạng thái', selectedAsset.status || 'Đang sử dụng']])}
              >
                In Biên Bản (A4)
              </Button>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};

