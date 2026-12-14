import { EmployeeSelect } from '../hr/EmployeeSelect';
import { AssetSelect, DepartmentSelect } from '../finance/FinanceMasterSelects';
import { dataService } from '../../services/dataService';
import React, { useEffect, useState } from 'react';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  SwapOutlined,
  CheckCircleOutlined,
  CarOutlined,
  ClockCircleOutlined,
  EyeOutlined,
  PrinterOutlined,
  SafetyCertificateOutlined,
  EnvironmentOutlined,
  UserOutlined,
  CheckOutlined,
  CloseOutlined,
  InboxOutlined,
  ArrowRightOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { companyHeading, useCompanyIdentity } from '../../services/companyIdentity';
import { Modal, Drawer, Form, Input, Select, Button, message, Card, Tag, Alert, Steps } from '../../custom-ui';
import { collectionsApi, assetTransfersApi } from '../../api/endpoints';
import { downloadFile, generateValidPdfBlob, generateValidXlsxBlob } from '../../utils/fileExporter';

export interface TransferItem {
  key: string;
  transferCode: string;
  assetId?: string;
  assetKey?: string;
  assetCode: string;
  assetName: string;
  category: string;
  serialNo: string;
  originalPrice: number;
  netBookValue: number;
  fromLocation: string;
  fromDepartment: string;
  fromCustodian: string;
  toLocation: string;
  toDepartment: string;
  toCustodian: string;
  carrierName: string;
  trackingCode: string;
  shippingCost: number;
  transferDate: string;
  expectedDeliveryDate: string;
  receivedDate?: string;
  reason: string;
  approver: string;
  approvedAt?: string;
  status: 'Chờ phê duyệt' | 'Đang vận chuyển' | 'Đã điều chuyển hoàn tất' | 'Từ chối điều chuyển';
  condition: string;
  receiveCondition?: string;
  notes: string;
}

const INITIAL_TRANSFERS: TransferItem[] = [];

export const AssetTransferModule: React.FC = () => {
  const company = useCompanyIdentity();
  const [data, setData] = useState<TransferItem[]>(INITIAL_TRANSFERS);
  const [assets, setAssets] = useState<any[]>([]);
  const [originLocation, setOriginLocation] = useState('');

  useEffect(() => {
    void loadData();
  }, []);

  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');

  // Modals & Drawers state
  const [modalOpen, setModalOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<TransferItem | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [receiveModalOpen, setReceiveModalOpen] = useState(false);
  const [receiveTarget, setReceiveTarget] = useState<TransferItem | null>(null);
  const [receiveConditionText, setReceiveConditionText] = useState('');
  const [saving, setSaving] = useState(false);

  const [form] = Form.useForm();

  const loadData = async () => {
    try {
      const items: TransferItem[] = [];
      let page = 1;
      let totalPages = 1;
      do {
        const response = await collectionsApi.get<TransferItem>('asset_transfers', { limit: 500, page });
        items.push(...(response.data?.data || []));
        totalPages = response.data?.pagination?.totalPages || 0;
        page++;
      } while (page <= totalPages);
      setData(items);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể tải danh sách điều chuyển tài sản.');
    }
  };

  // Metrics
  const totalTransfers = data.length;
  const inTransitCount = data.filter((d) => d.status === 'Đang vận chuyển').length;
  const pendingApprovalCount = data.filter((d) => d.status === 'Chờ phê duyệt').length;
  const completedCount = data.filter((d) => d.status === 'Đã điều chuyển hoàn tất').length;

  const handleOpenCreate = () => {
    form.resetFields();
    setOriginLocation('');
    void dataService.refreshGenericData('asset_items').then(setAssets).catch(() => { setAssets([]); message.error('Không tải được danh mục tài sản.'); });
    form.setFieldsValue({
      transferDate: new Date().toLocaleDateString('sv-SE'),
      shippingCost: 0,
    });
    setModalOpen(true);
  };

  const handleCreate = async (values: any) => {
    if (saving) return;
    const selectedAsset = assets.find((item) => String(item.id || item.key || '') === String(values.assetId || ''))
      || assets.find((item) => String(item.code || item.assetCode || '') === String(values.assetCode || ''));
    if (!selectedAsset) {
      message.error('Vui lòng chọn tài sản hợp lệ trong danh mục tài sản.');
      return;
    }
    const canonicalAssetId = String(selectedAsset.id || selectedAsset.key || '');
    setSaving(true);
    try {
      const saved = (await assetTransfersApi.create({
        ...values,
        assetId: canonicalAssetId,
        assetKey: canonicalAssetId,
        assetCode: String(selectedAsset.code || selectedAsset.assetCode || values.assetCode || ''),
      })).data.transfer as TransferItem;
      setData((current) => [saved, ...current]);
      await dataService.refreshGenericData('asset_transfers').catch(() => []);
      message.success(`Đã lập lệnh điều chuyển tài sản: ${saved.transferCode}`);
      setModalOpen(false);
      form.resetFields();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu lệnh điều chuyển tài sản.');
    } finally { setSaving(false); }
  };

  const handleTransition = async (record: TransferItem, status: TransferItem['status']) => {
    if (saving) return;
    setSaving(true);
    try {
      const updated = (await assetTransfersApi.transition(record.key, status === 'Đang vận chuyển' ? 'approve' : 'reject')).data.transfer as TransferItem;
      setData((current) => current.map((item) => item.key === record.key ? updated : item));
      setDetailItem((current) => current?.key === record.key ? updated : current);
      await dataService.refreshGenericData('asset_transfers').catch(() => []);
      message.success(status === 'Đang vận chuyển' ? `Đã lưu phê duyệt lệnh ${record.transferCode}.` : `Đã lưu từ chối lệnh ${record.transferCode}.`);
    } catch (error: any) { message.error(error?.response?.data?.message || 'Không thể cập nhật trạng thái điều chuyển.'); }
    finally { setSaving(false); }
  };

  const handleApprove = (record: TransferItem) => handleTransition(record, 'Đang vận chuyển');
  const handleReject = (record: TransferItem) => handleTransition(record, 'Từ chối điều chuyển');

  const handleOpenReceiveModal = (record: TransferItem) => {
    setReceiveTarget(record);
    setReceiveConditionText('');
    setReceiveModalOpen(true);
  };

  const handleConfirmReceive = async () => {
    if (!receiveTarget || saving) return;
    if (!receiveConditionText.trim()) { message.error('Nhập tình trạng tài sản thực tế khi nhận.'); return; }
    setSaving(true);
    try {
      const updated = (await assetTransfersApi.transition(receiveTarget.key, 'receive', { receiveCondition: receiveConditionText })).data.transfer as TransferItem;
      setData((current) => current.map((item) => item.key === receiveTarget.key ? updated : item));
      setDetailItem((current) => current?.key === receiveTarget.key ? updated : current);
      await Promise.allSettled([dataService.refreshGenericData('asset_transfers'), dataService.refreshGenericData('asset_items')]);
      message.success(`Đã lưu nghiệm thu và cập nhật vị trí tài sản ${receiveTarget.assetCode}.`);
      setReceiveModalOpen(false);
    } catch (error: any) { message.error(error?.response?.data?.message || 'Không thể lưu nghiệm thu điều chuyển.'); }
    finally { setSaving(false); }
  };

  const filteredData = data.filter((item) => {
    const matchSearch =
      (item.transferCode || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.assetCode || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.assetName || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.fromLocation || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.toLocation || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.toCustodian || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.trackingCode || '').toLowerCase().includes(searchText.toLowerCase());

    const matchStatus = statusFilter === 'all' || item.status === statusFilter;
    const matchLocation =
      locationFilter === 'all' ||
      item.fromLocation.includes(locationFilter) ||
      item.toLocation.includes(locationFilter);

    return matchSearch && matchStatus && matchLocation;
  });

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {/* KPI Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tổng số lệnh điều chuyển</div>
          <div style={{ fontSize: 22, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
            {totalTransfers} lệnh
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Đang trên đường vận chuyển</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>
            {inTransitCount} lô hàng
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Chờ lãnh đạo phê duyệt</div>
          <div style={{ fontSize: 22, color: '#D97706', marginTop: 4 }}>
            {pendingApprovalCount} lệnh chờ duyệt
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Đã hoàn tất điều chuyển</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>
            {completedCount} tài sản
          </div>
        </div>
      </div>

      {/* Action Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#bbb' }} />}
            placeholder="Tìm theo mã điều chuyển, mã TS, địa điểm gửi / nhận, vận đơn..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 340, borderRadius: 6 }}
            allowClear
          />
          <Select
            value={statusFilter}
            onChange={setStatusFilter}
            style={{ width: 180 }}
            options={[
              { label: 'Tất cả trạng thái', value: 'all' },
              { label: 'Chờ phê duyệt', value: 'Chờ phê duyệt' },
              { label: 'Đang vận chuyển', value: 'Đang vận chuyển' },
              { label: 'Đã điều chuyển hoàn tất', value: 'Đã điều chuyển hoàn tất' },
            ]}
          />
          <Select
            value={locationFilter}
            onChange={setLocationFilter}
            style={{ width: 170 }}
            options={[
              { label: 'Tất cả địa điểm', value: 'all' },
              { label: 'Hà Nội', value: 'Hà Nội' },
              { label: 'TP.HCM', value: 'TP.HCM' },
              { label: 'Đà Nẵng', value: 'Đà Nẵng' },
            ]}
          />
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<DownloadOutlined />} onClick={() => {
            const rows = [
              ['Mã lệnh', 'Mã tài sản', 'Tên tài sản', 'Số serial', 'Từ vị trí', 'Đến vị trí', 'Phòng ban gửi', 'Phòng ban nhận', 'Người bàn giao', 'Người nhận', 'Ngày gửi', 'Ngày dự kiến nhận', 'Ngày nhận', 'Cước vận chuyển', 'Trạng thái'],
              ...filteredData.map((item) => [item.transferCode, item.assetCode, item.assetName, item.serialNo, item.fromLocation, item.toLocation, item.fromDepartment, item.toDepartment, item.fromCustodian, item.toCustodian, item.transferDate, item.expectedDeliveryDate, item.receivedDate || '', item.shippingCost, item.status]),
            ];
            downloadFile('so_lenh_dieu_chuyen.xlsx', generateValidXlsxBlob(rows));
            message.success(`Đã xuất ${filteredData.length} lệnh điều chuyển.`);
          }}>
            Xuất Excel
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={handleOpenCreate}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Lập lệnh điều chuyển mới
          </Button>
        </div>
      </div>

      {/* Main Table */}
      <div className="transparent-table-card">
        <KTable
          dataSource={filteredData}
          columns={[
            {
              title: 'Mã điều chuyển, vận đơn',
              key: 'code',
              width: 170,
              render: (_: any, r: TransferItem) => (
                <div>
                  <span style={{ color: '#009688', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <SwapOutlined /> {r.transferCode}
                  </span>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                    <CarOutlined /> {r.trackingCode}
                  </div>
                </div>
              ),
            },
            {
              title: 'Tài sản, số Serial',
              key: 'asset',
              render: (_: any, r: TransferItem) => (
                <div>
                  <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14 }}>{r.assetName}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                    Mã TS: <span style={{ color: '#009688' }}>{r.assetCode}</span> · Serial: <code>{r.serialNo}</code>
                  </div>
                </div>
              ),
            },
            {
              title: 'Lộ trình điều chuyển',
              key: 'route',
              render: (_: any, r: TransferItem) => (
                <div>
                  <div style={{ fontSize: 12, color: '#DC2626', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <EnvironmentOutlined /> Từ: <span>{r.fromLocation}</span> ({r.fromCustodian})
                  </div>
                  <div style={{ fontSize: 12, color: '#16A34A', display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                    <ArrowRightOutlined /> Đến: <span>{r.toLocation}</span> ({r.toCustodian})
                  </div>
                </div>
              ),
            },
            {
              title: 'Thời gian, cước phí',
              key: 'time',
              render: (_: any, r: TransferItem) => (
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-primary, #0F172A)' }}>Gửi: {r.transferDate}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Dự kiến: {r.expectedDeliveryDate}</div>
                  <div style={{ fontSize: 12, color: '#009688' }}>Cước: {(Number(r.shippingCost) || 0).toLocaleString('vi-VN')} ₫</div>
                </div>
              ),
            },
            {
              title: 'Trạng thái',
              dataIndex: 'status',
              key: 'status',
              render: (s: string) => {
                let col = 'success';
                if (s === 'Đang vận chuyển') col = 'processing';
                if (s === 'Chờ phê duyệt') col = 'warning';
                if (s === 'Từ chối điều chuyển') col = 'error';
                return <Tag color={col}>{s}</Tag>;
              },
            },
            {
              title: 'Thao tác',
              key: 'act',
              width: 240,
              render: (_: any, r: TransferItem) => (
                <div style={{ display: 'flex', gap: 6 }}>
                  <Button
                    icon={<EyeOutlined />}
                    onClick={() => {
                      setDetailItem(r);
                      setDrawerOpen(true);
                    }}
                    title="Xem chi tiết lệnh điều chuyển"
                  >
                    Xem
                  </Button>
                  {r.status === 'Chờ phê duyệt' && (
                    <>
                      <Button
                        type="primary"
                        icon={<CheckOutlined />}
                        onClick={() => handleApprove(r)}
                        style={{ backgroundColor: '#16A34A', borderColor: '#16A34A' }}
                        title="Phê duyệt điều chuyển"
                      >
                        Duyệt
                      </Button>
                      <Button
                        danger
                        icon={<CloseOutlined />}
                        onClick={() => handleReject(r)}
                        title="Từ chối điều chuyển"
                      >
                        Từ chối
                      </Button>
                    </>
                  )}
                  {r.status === 'Đang vận chuyển' && (
                    <Button
                      type="primary"
                      icon={<SafetyCertificateOutlined />}
                      onClick={() => handleOpenReceiveModal(r)}
                      style={{ backgroundColor: '#16A34A', borderColor: '#16A34A' }}
                      title="Tiếp nhận và nghiệm thu"
                    >
                      Tiếp nhận
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
          pagination={{ pageSize: 8 }}
        />
      </div>

      {/* MODAL: Lập lệnh điều chuyển */}
      <Modal
        title="Lập lệnh điều chuyển tài sản giữa các chi nhánh"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={760}
      >
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14 }}>
            <Form.Item name="transferCode" label="Mã lệnh điều chuyển" rules={[{ required: true }]}>
              <Input placeholder="Ví dụ: DC-2026-008" />
            </Form.Item>
            <Form.Item name="assetId" label="Tài sản trong danh mục" rules={[{ required: true, message: 'Chọn tài sản' }]}>
              <AssetSelect
                valueKey="key"
                placeholder="Chọn tài sản"
                filter={(item) => item.status !== 'Đã thanh lý'}
                onCreated={(created) => setAssets((prev) => [...prev.filter((item) => String(item.id || item.key) !== created.key), created])}
                onSelectAsset={(asset) => {
                  setOriginLocation(String(asset?.location || ''));
                  form.setFieldsValue({
                    assetCode: asset?.code || asset?.assetCode || '',
                    assetName: asset?.name || asset?.assetName || '',
                    serialNo: asset?.serialNo || asset?.serialNumber || '',
                    fromLocation: asset?.location || '',
                    fromDepartment: asset?.department || '',
                    fromCustodianId: asset?.assignedToId || (asset?.assignedTo && asset.assignedTo !== 'Chưa cấp phát' ? asset.assignedTo : undefined),
                    fromCustodian: asset?.assignedTo || '',
                  });
                }}
              />
            </Form.Item>
            <Form.Item name="serialNo" label="Số Serial / Tag" rules={[{ required: true }]}>
              <Input placeholder="Ví dụ: 8H7K2X3" />
            </Form.Item>
          </div>

          <Form.Item name="assetName" label="Tên tài sản điều chuyển" rules={[{ required: true, message: 'Nhập tên tài sản' }]}>
            <Input placeholder="Ví dụ: Switch Core Cisco Catalyst 9300 48 Port" />
          </Form.Item>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', padding: 12, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ fontSize: 14, color: '#991B1B', marginBottom: 8 }}>ĐƠN VỊ XUẤT ĐI:</div>
              <Form.Item name="fromLocation" label="Địa điểm gửi" rules={[{ required: true }]}>
                <Input placeholder="Vị trí hiện tại của tài sản" />
              </Form.Item>
              <Form.Item name="fromDepartment" label="Phòng ban gửi" rules={[{ required: true }]}>
                <DepartmentSelect placeholder="Chọn phòng ban gửi" />
              </Form.Item>
              <Form.Item name="fromCustodianId" label="Người bàn giao gửi đi" rules={[{ required: true }]}>
                <EmployeeSelect
                  valueKey="id"
                  placeholder="Chọn nhân sự"
                  onSelectEmployee={(emp) => form.setFieldsValue({ fromCustodian: emp ? String(emp.name || emp.fullName || '').trim() : '' })}
                />
              </Form.Item>
            </div>

            <div style={{ background: 'var(--bg-surface, #FFFFFF)', padding: 12, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ fontSize: 14, color: '#166534', marginBottom: 8 }}>ĐƠN VỊ TIẾP NHẬN:</div>
              <Form.Item name="toLocation" label="Địa điểm nhận" rules={[{ required: true }]}>
                <Input placeholder="Ví dụ: Chi nhánh, kho, phòng nhận tài sản" />
              </Form.Item>
              <Form.Item name="toDepartment" label="Phòng ban nhận" rules={[{ required: true }]}>
                <DepartmentSelect placeholder="Chọn phòng ban nhận" />
              </Form.Item>
              <Form.Item name="toCustodianId" label="Người phụ trách tiếp nhận" rules={[{ required: true }]}>
                <EmployeeSelect
                  valueKey="id"
                  placeholder="Chọn nhân sự"
                  onSelectEmployee={(emp) => form.setFieldsValue({ toCustodian: emp ? String(emp.name || emp.fullName || '').trim() : '' })}
                />
              </Form.Item>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: 14, marginTop: 12 }}>
            <Form.Item name="carrierName" label="Đơn vị vận chuyển" rules={[{ required: true }]}>
              <Input placeholder="Ví dụ: Viettel Post Hỏa Tốc / Xe chuyên dụng Cty" />
            </Form.Item>
            <Form.Item name="trackingCode" label="Mã vận đơn / Biển số xe">
              <Input placeholder="Ví dụ: VTP-889123" />
            </Form.Item>
            <Form.Item name="shippingCost" label="Cước phí vận chuyển">
              <Input type="number" min={0} step={100000} placeholder="Đơn vị: VNĐ" />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="transferDate" label="Ngày bắt đầu gửi" rules={[{ required: true }]}>
              <Input type="date" />
            </Form.Item>
            <Form.Item name="expectedDeliveryDate" label="Ngày dự kiến đến nơi" rules={[{ required: true }]}>
              <Input type="date" />
            </Form.Item>
          </div>

          <Form.Item name="reason" label="Mục đích, lý do điều chuyển" rules={[{ required: true, message: 'Nhập lý do điều chuyển' }]}>
            <Input placeholder="Ví dụ: Tăng cường hạ tầng phục vụ dự án Core Gateway phía Nam" />
          </Form.Item>

          <Form.Item name="condition" label="Hiện trạng kỹ thuật đóng gói xuất kho">
            <Input placeholder="Ví dụ: Mới 100%, đóng thùng gỗ xốp bảo vệ chống va đập" />
          </Form.Item>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy bỏ</Button>
            <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Xác nhận lập lệnh điều chuyển
            </Button>
          </div>
        </Form>
      </Modal>

      {/* DRAWER: Chi Tiết Lệnh Điều Chuyển và Lộ Trình Vận Chuyển */}
      <Drawer
        title="Lệnh điều chuyển tài sản và lộ trình vận tải"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={580}
      >
        {detailItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Header Document */}
            <div style={{ textAlign: 'center', borderBottom: '2px solid #009688', paddingBottom: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', letterSpacing: 0.5 }}>{companyHeading(company)}</div>
              <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)', marginTop: 2 }}>
                LỆNH ĐIỀU CHUYỂN TÀI SẢN NỘI BỘ
              </div>
              <div style={{ fontSize: 13, color: '#009688' }}>
                Mã số: {detailItem.transferCode} · Ngày lập: {detailItem.transferDate}
              </div>
            </div>

            {/* Stepper Process Timeline */}
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', padding: 16, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)', marginBottom: 12 }}>Tiến trình điều chuyển thực tế:</div>
              <Steps
                direction="vertical"
                current={
                  detailItem.status === 'Chờ phê duyệt'
                    ? 0
                    : detailItem.status === 'Đang vận chuyển'
                    ? 1
                    : 2
                }
                items={[
                  {
                    title: 'Lập lệnh và duyệt xuất kho',
                    description: detailItem.approvedAt
                      ? `Đã duyệt bởi ${detailItem.approver} vào ${detailItem.approvedAt}`
                      : 'Chờ phê duyệt',
                  },
                  {
                    title: 'Đang vận chuyển liên tỉnh',
                    description: `${detailItem.carrierName} · Vận đơn: ${detailItem.trackingCode} (Dự kiến đến: ${detailItem.expectedDeliveryDate})`,
                  },
                  {
                    title: 'Tiếp nhận và nghiệm thu tại điểm đến',
                    description: detailItem.receivedDate
                      ? `Đã tiếp nhận bởi ${detailItem.toCustodian} vào ${detailItem.receivedDate}`
                      : `Chờ cán bộ ${detailItem.toCustodian} xác nhận nhận hàng`,
                  },
                ]}
              />
            </div>

            {/* Equipment Spec Table */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14, fontSize: 13 }}>
              <div style={{ color: 'var(--text-primary, #0F172A)', marginBottom: 8 }}>Thông tin tài sản điều chuyển:</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Tên thiết bị:</span>
                  <span>{detailItem.assetName}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Mã tài sản:</span>
                  <span style={{ color: '#009688' }}>{detailItem.assetCode}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Số Serial:</span>
                  <code>{detailItem.serialNo}</code>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Nguyên giá / Còn lại:</span>
                  <span>{(Number(detailItem.originalPrice) || 0).toLocaleString('vi-VN')} ₫ / <span style={{ color: '#16A34A' }}>{(Number(detailItem.netBookValue) || 0).toLocaleString('vi-VN')} ₫</span></span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Hiện trạng đóng gói:</span>
                  <span>{detailItem.condition}</span>
                </div>
                {detailItem.receiveCondition && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#16A34A' }}>
                    <span>Hiện trạng khi nhận:</span>
                    <span>{detailItem.receiveCondition}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Locations Breakdown */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 13 }}>
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid #FECACA', padding: 10, borderRadius: 6 }}>
                <div style={{ color: '#991B1B' }}>ĐIỂM ĐI:</div>
                <div>{detailItem.fromLocation}</div>
                <div style={{ color: 'var(--text-muted, #64748B)' }}>{detailItem.fromDepartment}</div>
                <div>Phụ trách: <span>{detailItem.fromCustodian}</span></div>
              </div>
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid #BBF7D0', padding: 10, borderRadius: 6 }}>
                <div style={{ color: '#166534' }}>ĐIỂM ĐẾN:</div>
                <div>{detailItem.toLocation}</div>
                <div style={{ color: 'var(--text-muted, #64748B)' }}>{detailItem.toDepartment}</div>
                <div>Phụ trách: <span>{detailItem.toCustodian}</span></div>
              </div>
            </div>

            {/* Reason */}
            <div style={{ background: 'var(--color-accent-soft, #E0F2F1)', border: '1px solid var(--border-color, #E2E8F0)', padding: 10, borderRadius: 6, fontSize: 13 }}>
              <span style={{ color: '#009688' }}>Mục đích điều chuyển: </span>
              <span>{detailItem.reason}</span>
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <Button
                icon={<PrinterOutlined />}
                onClick={() => downloadFile(`lenh_dieu_chuyen_${detailItem.transferCode}.pdf`, generateValidPdfBlob(`LENH DIEU CHUYEN ${detailItem.transferCode}`, `${detailItem.assetCode} | ${detailItem.assetName}`, [
                  `Tu: ${detailItem.fromLocation} / ${detailItem.fromDepartment} / ${detailItem.fromCustodian}`,
                  `Den: ${detailItem.toLocation} / ${detailItem.toDepartment} / ${detailItem.toCustodian}`,
                  `Don vi van chuyen: ${detailItem.carrierName} | Van don: ${detailItem.trackingCode}`,
                  `Ngay gui: ${detailItem.transferDate} | Du kien: ${detailItem.expectedDeliveryDate} | Da nhan: ${detailItem.receivedDate || 'Chua nhan'}`,
                  `Gia tri tai san: ${(Number(detailItem.originalPrice) || 0).toLocaleString('vi-VN')} VND | Gia tri con lai: ${(Number(detailItem.netBookValue) || 0).toLocaleString('vi-VN')} VND`,
                  `Cuoc van chuyen: ${(Number(detailItem.shippingCost) || 0).toLocaleString('vi-VN')} VND`,
                  `Ly do: ${detailItem.reason}`,
                  `Tinh trang khi gui: ${detailItem.condition || 'Chua ghi nhan'}`,
                  `Tinh trang khi nhan: ${detailItem.receiveCondition || 'Chua nhan'}`,
                  `Trang thai: ${detailItem.status} | Nguoi duyet: ${detailItem.approver || 'Chua duyet'}`,
                ]))}
                style={{ flex: 1 }}
              >
                In lệnh điều chuyển
              </Button>
              {detailItem.status === 'Chờ phê duyệt' && (
                <Button
                  type="primary"
                  icon={<CheckOutlined />}
                  onClick={() => handleApprove(detailItem)}
                  style={{ backgroundColor: '#009688', borderColor: '#009688', flex: 1 }}
                >
                  Duyệt lệnh xuất kho
                </Button>
              )}
              {detailItem.status === 'Đang vận chuyển' && (
                <Button
                  type="primary"
                  icon={<SafetyCertificateOutlined />}
                  onClick={() => handleOpenReceiveModal(detailItem)}
                  style={{ backgroundColor: '#16A34A', borderColor: '#16A34A', flex: 1 }}
                >
                  Xác nhận tiếp nhận
                </Button>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {/* MODAL: Nghiệm thu tiếp nhận tài sản tại nơi đến */}
      <Modal
        title="Biên bản nghiệm thu và tiếp nhận tài sản điều chuyển"
        open={receiveModalOpen}
        onCancel={() => setReceiveModalOpen(false)}
        footer={null}
        width={460}
      >
        {receiveTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 10 }}>
            <Alert
              message="Xác nhận tiếp nhận tài sản đến đích"
              description={`Xác nhận lô hàng "${receiveTarget.assetName}" (Vận đơn: ${receiveTarget.trackingCode}) đã được giao an toàn đến ${receiveTarget.toLocation}.`}
              type="success"
              showIcon
            />

            <div>
              <label style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)', display: 'block', marginBottom: 6 }}>
                Đánh giá tình trạng ngoại quan và kỹ thuật khi nhận:
              </label>
              <Input.TextArea
                rows={3}
                value={receiveConditionText}
                onChange={(e) => setReceiveConditionText(e.target.value)}
                placeholder="Nhập tình trạng máy khi mở niêm phong kiểm tra..."
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
              <Button onClick={() => setReceiveModalOpen(false)}>Hủy</Button>
              <Button
                type="primary"
                icon={<CheckCircleOutlined />}
                onClick={handleConfirmReceive}
                loading={saving}
                style={{ backgroundColor: '#16A34A', borderColor: '#16A34A' }}
              >
                Xác nhận nghiệm thu
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
