import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  EditOutlined,
  PictureOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import {
  Button,
  Checkbox,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Tag,
  message,
} from '../../custom-ui';
import { KTable } from '../../components/KTable';
import {
  shopSourcesApi,
  type ShopSourceProductRecord,
  type ShopSourceRecord,
} from '../../api/endpoints';
import { useDomainEventInvalidation } from '../../services/domainEvents';
import { invalidateShopProductsCache } from './FinanceMasterSelects';

const formatVnd = (n: number | undefined | null) => `${Math.round(Number(n || 0)).toLocaleString('vi-VN')} đ`;

const VAT_OPTIONS = [
  { value: '10', label: '10%' },
  { value: '8', label: '8% (Giảm thuế GTGT)' },
  { value: '5', label: '5%' },
  { value: '0', label: '0%' },
  { value: '-2', label: 'Không chịu thuế GTGT' },
  { value: '-1', label: 'Không kê khai tính nộp' },
];

const buildPaymentCodeExample = (prefix: string, toLen: number, suffixType: string): string => {
  const clean = String(prefix || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (!clean) return '';
  const len = Math.max(1, Math.min(20, Math.floor(Number(toLen) || 10)));
  if (suffixType === 'letters') return `${clean}${'A'.repeat(len)}`;
  if (suffixType === 'alphanumeric') return `${clean}${'1A'.repeat(Math.ceil(len / 2)).slice(0, len)}`;
  return `${clean}${'1'.repeat(len)}`;
};

const PAYMENT_SUFFIX_LENGTH_OPTIONS = [3, 4, 5, 6, 7, 8, 9, 10];

async function readAndResizeImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => resolve(dataUrl);
      img.onload = () => {
        const maxDim = 640;
        let w = img.width || maxDim;
        let h = img.height || maxDim;
        if (w > maxDim || h > maxDim) {
          if (w >= h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL('image/webp', 0.85));
        } catch {
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const ShopProductsPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [form] = Form.useForm();

  const initialShopId = new URLSearchParams(location.search).get('shopId') || '';
  const [shops, setShops] = useState<ShopSourceRecord[]>([]);
  const [selectedShopId, setSelectedShopId] = useState<string>(initialShopId);
  const [activeShop, setActiveShop] = useState<ShopSourceRecord | null>(null);
  const [products, setProducts] = useState<ShopSourceProductRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ShopSourceProductRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [imagePreview, setImagePreview] = useState('');
  const [isDefaultChecked, setIsDefaultChecked] = useState(false);
  const [payPrefix, setPayPrefix] = useState('');
  const [paySuffixFrom, setPaySuffixFrom] = useState(3);
  const [paySuffixTo, setPaySuffixTo] = useState(10);
  const [paySuffixType, setPaySuffixType] = useState<'digits' | 'alphanumeric' | 'letters'>('digits');

  const loadShops = useCallback(async () => {
    try {
      const res = await shopSourcesApi.list({ status: 'all' });
      const list = Array.isArray(res.data?.shops) ? res.data.shops : [];
      setShops(list);
      if (!selectedShopId && list.length > 0) {
        setSelectedShopId(list[0].id);
      }
    } catch {
      // ignore transient error
    }
  }, [selectedShopId]);

  const loadProducts = useCallback(async (shopId: string) => {
    if (!shopId) {
      setProducts([]);
      setActiveShop(null);
      return;
    }
    setLoading(true);
    try {
      const res = await shopSourcesApi.listProducts(shopId);
      setActiveShop(res.data?.shop || null);
      setProducts(Array.isArray(res.data?.products) ? res.data.products : []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được danh sách sản phẩm của nguồn thu.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const qId = new URLSearchParams(location.search).get('shopId') || '';
    if (qId && qId !== selectedShopId) {
      setSelectedShopId(qId);
    }
  }, [location.search]);

  useEffect(() => {
    void loadShops();
  }, [loadShops]);

  useEffect(() => {
    if (selectedShopId) {
      void loadProducts(selectedShopId);
    }
  }, [selectedShopId, loadProducts]);

  useDomainEventInvalidation(['shops'], () => {
    void loadShops();
    if (selectedShopId) void loadProducts(selectedShopId);
  });

  const filteredProducts = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      String(p.name || '').toLowerCase().includes(q)
      || String(p.code || '').toLowerCase().includes(q)
      || String(p.apiSku || '').toLowerCase().includes(q)
      || String(p.paymentCodePrefix || '').toLowerCase().includes(q),
    );
  }, [products, searchText]);

  const openCreate = () => {
    if (!selectedShopId) {
      message.warning('Vui lòng chọn Nguồn thu trước khi thêm sản phẩm.');
      return;
    }
    setEditing(null);
    setImagePreview('');
    setIsDefaultChecked(products.length === 0);
    setPayPrefix('');
    setPaySuffixFrom(3);
    setPaySuffixTo(10);
    setPaySuffixType('digits');
    form.resetFields();
    form.setFieldsValue({
      code: `SP-${String(products.length + 1).padStart(2, '0')}`,
      name: '',
      unit: 'Lần',
      unitPrice: 0,
      vatRate: '10',
      apiSku: '',
      paymentCodePrefix: '',
      paymentCodeSuffixFrom: 3,
      paymentCodeSuffixTo: 10,
      paymentCodeSuffixType: 'digits',
      imageUrl: '',
      status: 'active',
      description: '',
    });
    setModalOpen(true);
  };

  const openEdit = (row: ShopSourceProductRecord) => {
    setEditing(row);
    setImagePreview(row.imageUrl || '');
    setIsDefaultChecked(Boolean(row.isDefault));
    const nextPrefix = String(row.paymentCodePrefix || '').trim().toUpperCase();
    const nextFrom = Number(row.paymentCodeSuffixFrom ?? 3) || 3;
    const nextTo = Number(row.paymentCodeSuffixTo ?? 10) || 10;
    const nextType = (row.paymentCodeSuffixType || 'digits') as 'digits' | 'alphanumeric' | 'letters';
    setPayPrefix(nextPrefix);
    setPaySuffixFrom(nextFrom);
    setPaySuffixTo(nextTo);
    setPaySuffixType(nextType);
    form.resetFields();
    form.setFieldsValue({
      code: row.code,
      name: row.name,
      unit: row.unit || 'Lần',
      unitPrice: Number(row.unitPrice || 0),
      vatRate: String(row.vatRate ?? 10),
      apiSku: row.apiSku || '',
      paymentCodePrefix: nextPrefix,
      paymentCodeSuffixFrom: nextFrom,
      paymentCodeSuffixTo: nextTo,
      paymentCodeSuffixType: nextType,
      imageUrl: row.imageUrl || '',
      status: row.status || 'active',
      description: row.description || '',
    });
    setModalOpen(true);
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      message.error('Vui lòng chọn tệp hình ảnh (PNG, JPG, WebP).');
      return;
    }
    try {
      const dataUrl = await readAndResizeImageFile(file);
      setImagePreview(dataUrl);
      form.setFieldsValue({ imageUrl: dataUrl });
      message.success('Đã tải ảnh sản phẩm.');
    } catch {
      message.error('Không thể xử lý tệp ảnh đã chọn.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSave = async (vals: any) => {
    if (!selectedShopId) return;
    setSaving(true);
    try {
      const payload: Partial<ShopSourceProductRecord> = {
        code: String(vals.code || '').trim().toUpperCase(),
        name: String(vals.name || '').trim(),
        unit: String(vals.unit || 'Lần').trim() || 'Lần',
        unitPrice: Math.max(0, Math.round(Number(vals.unitPrice || 0))),
        vatRate: vals.vatRate !== undefined && vals.vatRate !== '' ? Number(vals.vatRate) : 10,
        apiSku: String(vals.apiSku || '').trim(),
        paymentCodePrefix: String(vals.paymentCodePrefix || '').trim().toUpperCase(),
        paymentCodeSuffixFrom: Number(vals.paymentCodeSuffixFrom ?? 3) || 3,
        paymentCodeSuffixTo: Number(vals.paymentCodeSuffixTo ?? 10) || 10,
        paymentCodeSuffixType: (vals.paymentCodeSuffixType || 'digits') as 'digits' | 'alphanumeric' | 'letters',
        imageUrl: String(imagePreview || vals.imageUrl || '').trim(),
        isDefault: isDefaultChecked,
        status: vals.status === 'inactive' ? 'inactive' : 'active',
        description: String(vals.description || '').trim(),
      };
      if (editing) {
        const res = await shopSourcesApi.updateProduct(selectedShopId, editing.id, payload);
        const synced = Number(res.data?.syncStats?.matchedBankCount || 0);
        message.success(`Đã cập nhật sản phẩm ${payload.code}${synced > 0 ? ` và tự động khớp ${synced} giao dịch ngân hàng` : ''}.`);
      } else {
        const res = await shopSourcesApi.createProduct(selectedShopId, payload);
        const synced = Number(res.data?.syncStats?.matchedBankCount || 0);
        message.success(`Đã thêm sản phẩm ${payload.code} vào nguồn thu${synced > 0 ? ` và tự động khớp ${synced} giao dịch ngân hàng` : ''}.`);
      }
      setModalOpen(false);
      invalidateShopProductsCache(selectedShopId);
      await loadProducts(selectedShopId);
      await loadShops();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu sản phẩm.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row: ShopSourceProductRecord) => {
    if (!selectedShopId) return;
    try {
      await shopSourcesApi.deleteProduct(selectedShopId, row.id);
      invalidateShopProductsCache(selectedShopId);
      message.success(`Đã xóa sản phẩm ${row.code}.`);
      await loadProducts(selectedShopId);
      await loadShops();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể xóa sản phẩm.');
    }
  };

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Button
            icon={<ArrowLeftOutlined />}
            onClick={() => navigate('/admin/finance/cash/settings?tab=shops')}
          >
            Quay lại Nguồn thu
          </Button>
          <Select
            aria-label="Chọn nguồn thu"
            value={selectedShopId || undefined}
            placeholder="Chọn Nguồn thu"
            style={{ width: 280 }}
            options={shops.map((s) => ({ value: s.id, label: `${s.code} - ${s.name} (${s.productCount || 0} SP)` }))}
            onChange={(val: string) => {
              setSelectedShopId(val);
              navigate(`/admin/finance/cash/settings/products?shopId=${encodeURIComponent(val)}`, { replace: true });
            }}
          />
          {activeShop && (
            <Tag color="processing">
              Người mua mặc định: {activeShop.defaultBuyerName || 'Bán cho người tiêu dùng'}
            </Tag>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm mã, tên sản phẩm, mã API..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 240 }}
            allowClear
          />
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => selectedShopId && void loadProducts(selectedShopId)}>
            Làm mới
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={openCreate}
          >
            Thêm sản phẩm
          </Button>
        </div>
      </div>

      <KTable
        rowKey="id"
        dataSource={filteredProducts}
        loading={loading}
        locale={{ emptyText: 'Nguồn thu này chưa có sản phẩm nào. Bấm Thêm sản phẩm để khai báo danh mục hàng hóa, dịch vụ kèm ảnh.' }}
        pagination={{ pageSize: 20, showSizeChanger: true }}
        columns={[
          {
            title: 'Ảnh',
            dataIndex: 'imageUrl',
            key: 'imageUrl',
            width: 72,
            render: (url: string, row: ShopSourceProductRecord) => (
              url ? (
                <img
                  src={url}
                  alt={row.name}
                  style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 6, border: '1px solid #E2E8F0', display: 'block' }}
                />
              ) : (
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 6,
                    border: '1px solid #E2E8F0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#94A3B8',
                  }}
                >
                  <PictureOutlined style={{ fontSize: 18 }} />
                </div>
              )
            ),
          },
          {
            title: 'Mã sản phẩm',
            dataIndex: 'code',
            key: 'code',
            width: 130,
            render: (code: string, row: ShopSourceProductRecord) => (
              <div>
                <div style={{ color: '#009688' }}>{code}</div>
                {row.apiSku && <div style={{ fontSize: 12, color: '#64748B' }}>API: {row.apiSku}</div>}
              </div>
            ),
          },
          {
            title: 'Tên sản phẩm, dịch vụ',
            dataIndex: 'name',
            key: 'name',
            render: (name: string, row: ShopSourceProductRecord) => (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span>{name}</span>
                  {row.isDefault && <Tag color="processing">Mặc định</Tag>}
                </div>
                {row.paymentCodePrefix && (
                  <div style={{ fontSize: 12, color: '#0F766E' }}>
                    {`Mã TT: ${row.paymentCodePrefix} (${row.paymentCodeSuffixFrom ?? 3}-${row.paymentCodeSuffixTo ?? 10} ${row.paymentCodeSuffixType === 'letters' ? 'Chữ cái' : row.paymentCodeSuffixType === 'alphanumeric' ? 'Chữ và số' : 'Số nguyên'})${row.paymentCodeExample ? ` - VD: ${row.paymentCodeExample}` : ''}`}
                  </div>
                )}
                {row.description && <div style={{ fontSize: 12, color: '#64748B' }}>{row.description}</div>}
              </div>
            ),
          },
          { title: 'Đơn vị tính', dataIndex: 'unit', key: 'unit', width: 100 },
          {
            title: 'Đơn giá',
            dataIndex: 'unitPrice',
            key: 'unitPrice',
            width: 130,
            render: (v: number) => formatVnd(v),
          },
          {
            title: 'Thuế GTGT',
            dataIndex: 'vatRate',
            key: 'vatRate',
            width: 110,
            render: (v: number) => (v === -2 ? 'KCT' : v === -1 ? 'KKKNT' : `${v}%`),
          },
          {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 135,
            render: (s: string) => <Tag color={s === 'active' ? 'success' : 'default'}>{s === 'active' ? 'Đang hoạt động' : 'Ngưng hoạt động'}</Tag>,
          },
          {
            title: 'Thao tác',
            key: 'actions',
            width: 160,
            render: (_: any, row: ShopSourceProductRecord) => (
              <div style={{ display: 'flex', gap: 6 }}>
                <Button icon={<EditOutlined />} onClick={() => openEdit(row)}>Sửa</Button>
                <Popconfirm
                  title="Xóa sản phẩm này?"
                  description="Sản phẩm sẽ bị xóa khỏi danh mục của nguồn thu."
                  okText="Xóa"
                  cancelText="Hủy"
                  onConfirm={() => void handleDelete(row)}
                >
                  <Button danger icon={<DeleteOutlined />} aria-label={`Xóa ${row.code}`} />
                </Popconfirm>
              </div>
            ),
          },
        ]}
      />

      <Modal
        open={modalOpen}
        title={editing ? `Cập nhật sản phẩm: ${editing.code}` : 'Thêm sản phẩm cho Nguồn thu'}
        width={680}
        onCancel={() => setModalOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              loading={saving}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void form.submit()}
            >
              Lưu sản phẩm
            </Button>
          </div>
        }
      >
        <Form form={form} layout="vertical" onFinish={handleSave}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 14 }}>
              {imagePreview ? (
                <img
                  src={imagePreview}
                  alt="Ảnh sản phẩm"
                  style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 8, border: '1px solid #E2E8F0', flexShrink: 0 }}
                />
              ) : (
                <div
                  style={{
                    width: 72,
                    height: 72,
                    borderRadius: 8,
                    border: '1px dashed #CBD5E1',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#94A3B8',
                    flexShrink: 0,
                  }}
                >
                  <PictureOutlined style={{ fontSize: 24 }} />
                </div>
              )}
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => void handleImageFileChange(e)}
                  />
                  <Button icon={<UploadOutlined />} onClick={() => fileInputRef.current?.click()}>
                    Tải ảnh sản phẩm
                  </Button>
                  {imagePreview && (
                    <Button
                      danger
                      onClick={() => {
                        setImagePreview('');
                        form.setFieldsValue({ imageUrl: '' });
                      }}
                    >
                      Xóa ảnh
                    </Button>
                  )}
                </div>
                <Input
                  placeholder="Hoặc dán đường dẫn URL ảnh sản phẩm (https://...)"
                  value={imagePreview.startsWith('data:') ? '' : imagePreview}
                  onChange={(e) => {
                    const val = e.target.value;
                    setImagePreview(val);
                    form.setFieldsValue({ imageUrl: val });
                  }}
                />
              </div>
            </div>

            <Form.Item name="code" label="Mã sản phẩm" rules={[{ required: true, message: 'Nhập mã sản phẩm' }]}>
              <Input placeholder="Ví dụ: DV1" maxLength={60} />
            </Form.Item>
            <Form.Item name="apiSku" label="Mã ánh xạ API ngoài">
              <Input placeholder="Khớp với biến {{product_code}} từ web ngoài" maxLength={80} />
            </Form.Item>
            <Form.Item name="name" label="Tên sản phẩm, dịch vụ" rules={[{ required: true, message: 'Nhập tên sản phẩm hoặc dịch vụ' }]} style={{ gridColumn: '1 / -1' }}>
              <Input placeholder="Nhập tên sản phẩm hoặc dịch vụ hiển thị trên hóa đơn" maxLength={240} />
            </Form.Item>
            <Form.Item name="unit" label="Đơn vị tính" rules={[{ required: true, message: 'Nhập đơn vị tính' }]}>
              <Input placeholder="Lần, Gói, Tháng..." maxLength={40} />
            </Form.Item>
            <Form.Item name="unitPrice" label="Đơn giá tham khảo (VND)">
              <InputNumber min={0} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="vatRate" label="Thuế suất GTGT">
              <Select options={VAT_OPTIONS} />
            </Form.Item>
            <Form.Item name="status" label="Trạng thái">
              <Select
                options={[
                  { value: 'active', label: 'Đang hoạt động' },
                  { value: 'inactive', label: 'Ngưng hoạt động' },
                ]}
              />
            </Form.Item>
            <Form.Item name="description" label="Mô tả sản phẩm" style={{ gridColumn: '1 / -1' }}>
              <Input placeholder="Mô tả chi tiết sản phẩm, gói dịch vụ" maxLength={400} />
            </Form.Item>

            <div style={{ gridColumn: '1 / -1', fontSize: 13.5, color: '#0F766E', paddingTop: 4 }}>
              Cấu trúc mã thanh toán (tự động đồng bộ sao kê ngân hàng, thu chi, đơn bán hàng và hóa đơn)
            </div>

            <Form.Item name="paymentCodePrefix" label="Tiền tố" extra="2-12 ký tự chữ cái (VD: DH, DONHANG)">
              <Input
                placeholder="DH"
                maxLength={12}
                onChange={(e) => {
                  const up = e.target.value.toUpperCase().replace(/[^A-Z]/g, '');
                  setPayPrefix(up);
                  form.setFieldsValue({ paymentCodePrefix: up });
                }}
              />
            </Form.Item>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, alignItems: 'start' }}>
              <Form.Item name="paymentCodeSuffixFrom" label="Hậu tố Từ">
                <Select
                  onChange={(v: number) => {
                    const n = Number(v) || 3;
                    setPaySuffixFrom(n);
                    if (paySuffixTo < n) {
                      setPaySuffixTo(n);
                      form.setFieldsValue({ paymentCodeSuffixTo: n });
                    }
                  }}
                  options={PAYMENT_SUFFIX_LENGTH_OPTIONS.map((n) => ({ value: n, label: `Từ ${n} ký tự` }))}
                />
              </Form.Item>
              <Form.Item name="paymentCodeSuffixTo" label="Đến">
                <Select
                  onChange={(v: number) => {
                    const n = Number(v) || 10;
                    setPaySuffixTo(n);
                    if (paySuffixFrom > n) {
                      setPaySuffixFrom(n);
                      form.setFieldsValue({ paymentCodeSuffixFrom: n });
                    }
                  }}
                  options={PAYMENT_SUFFIX_LENGTH_OPTIONS.map((n) => ({ value: n, label: `Đến ${n} ký tự` }))}
                />
              </Form.Item>
              <Form.Item name="paymentCodeSuffixType" label="Là">
                <Select
                  onChange={(v: any) => setPaySuffixType((v || 'digits') as 'digits' | 'alphanumeric' | 'letters')}
                  options={[
                    { value: 'digits', label: 'Số nguyên' },
                    { value: 'alphanumeric', label: 'Chữ và số' },
                    { value: 'letters', label: 'Chữ cái' },
                  ]}
                />
              </Form.Item>
            </div>

            <div style={{ gridColumn: '1 / -1', fontSize: 13, color: '#0F766E' }}>
              {`Ví dụ: ${buildPaymentCodeExample(payPrefix || 'DH', paySuffixTo, paySuffixType)}`}
              {payPrefix ? ` (đang áp dụng nhận diện tiền tố ${payPrefix})` : ' (nhập Tiền tố ở trên để bật tự đồng bộ sao kê cho sản phẩm này)'}
            </div>

            <div style={{ gridColumn: '1 / -1' }}>
              <Checkbox
                checked={isDefaultChecked}
                onChange={(e: any) => setIsDefaultChecked(Boolean(e?.target?.checked))}
              >
                Đặt làm sản phẩm mặc định khi lập hóa đơn cho nguồn thu này
              </Checkbox>
            </div>
          </div>
        </Form>
      </Modal>
    </div>
  );
};
