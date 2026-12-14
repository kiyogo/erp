import React, { useState } from 'react';
import { PlusOutlined } from '@ant-design/icons';
import { Button, Form, Input, Modal, Select, message } from '../../custom-ui';
import { collectionsApi, crmContactsApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { generateEntityUuid } from '../../services/dataService';
import { TaxCodeLookupButton } from '../../modules/finance/TaxCodeLookupModal';

export type QuickAddEntityKind = 'customer' | 'supplier' | 'inventory';

interface QuickAddStackModalProps {
  open: boolean;
  kind: QuickAddEntityKind;
  onClose: () => void;
  onCreated: (created: any) => void;
}

const TITLES: Record<QuickAddEntityKind, string> = {
  customer: 'Thêm khách hàng',
  supplier: 'Thêm nhà cung cấp',
  inventory: 'Thêm vật tư, hàng hóa và dịch vụ',
};

export const QuickAddStackModal: React.FC<QuickAddStackModalProps> = ({ open, kind, onClose, onCreated }) => {
  const { user } = useAuth();
  const canCreate = user?.role === 'ADMIN';
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);

  if (!canCreate) return null;

  const handleFinish = async (values: any) => {
    setSaving(true);
    try {
      if (kind === 'inventory') {
        const key = generateEntityUuid();
        const sku = String(values.sku || '').trim().toUpperCase();
        const payload = {
          key,
          sku,
          name: String(values.name || '').trim(),
          unit: String(values.unit || 'Cái').trim(),
          category: String(values.category || 'Hàng hóa').trim(),
          unitPrice: Math.max(0, Math.round(Number(values.unitPrice || 0))),
          costPrice: Math.max(0, Math.round(Number(values.costPrice || 0))),
          stockQty: 0,
          status: 'Còn hàng',
        };
        const res: any = await collectionsApi.create('finance_inventory', payload);
        const created = res?.data?.record || payload;
        message.success(`Đã thêm hàng hóa ${payload.name}.`);
        form.resetFields();
        onCreated(created);
        onClose();
        return;
      }

      const role = kind === 'customer' ? 'customer' : 'supplier';
      const payload: any = {
        name: String(values.name || '').trim(),
        taxCode: String(values.taxCode || '').trim(),
        phone: String(values.phone || '').trim(),
        email: String(values.email || '').trim(),
        address: String(values.address || '').trim(),
        type: role,
        roles: [role],
        status: 'Đang hoạt động',
      };
      const res: any = await crmContactsApi.create(payload);
      const created = res?.data?.contact || res?.data?.data || payload;
      message.success(`Đã thêm ${kind === 'customer' ? 'khách hàng' : 'nhà cung cấp'} ${payload.name}.`);
      form.resetFields();
      onCreated(created);
      onClose();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu đối tượng mới.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={TITLES[kind]} open={open} onCancel={() => !saving && onClose()} confirmLoading={saving} maskClosable={!saving} footer={null} width={580} zIndex={1200}>
      <div onSubmit={(e) => e.stopPropagation()}>
      <Form form={form} layout="vertical" onFinish={handleFinish} style={{ marginTop: 14 }}>
        {kind === 'inventory' ? (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 }}>
              <Form.Item name="sku" label="Mã hàng hóa" rules={[{ required: true, message: 'Nhập mã hàng' }]}>
                <Input placeholder="VD: DV-CLOUD-01" />
              </Form.Item>
              <Form.Item name="name" label="Tên hàng hóa, dịch vụ" rules={[{ required: true, message: 'Nhập tên hàng hóa' }]}>
                <Input placeholder="Nhập tên vật tư hoặc dịch vụ" />
              </Form.Item>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
              <Form.Item name="unit" label="Đơn vị tính" initialValue="Gói" rules={[{ required: true }]}>
                <Input placeholder="Gói, Cái, Tháng..." />
              </Form.Item>
              <Form.Item name="unitPrice" label="Đơn giá bán">
                <Input type="number" min={0} placeholder="0" />
              </Form.Item>
              <Form.Item name="costPrice" label="Đơn giá vốn">
                <Input type="number" min={0} placeholder="0" />
              </Form.Item>
            </div>
            <Form.Item name="category" label="Nhóm tính chất" initialValue="Hàng hóa">
              <Select
                options={[
                  { value: 'Hàng hóa', label: 'Hàng hóa tồn kho' },
                  { value: 'Dịch vụ', label: 'Dịch vụ không qua kho' },
                  { value: 'Nguyên vật liệu', label: 'Nguyên vật liệu' },
                  { value: 'Công cụ dụng cụ', label: 'Công cụ dụng cụ' },
                ]}
              />
            </Form.Item>
          </>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', marginBottom: 14 }}>
              <div style={{ flex: 1 }}>
                <Form.Item name="taxCode" label="Mã số thuế" style={{ marginBottom: 0 }}>
                  <Input placeholder="Nhập 10 hoặc 13 chữ số để tra cứu tự động" />
                </Form.Item>
              </div>
              <TaxCodeLookupButton
                getTaxCode={() => String(form.getFieldValue('taxCode') || '')}
                onApply={(info) => {
                  form.setFieldsValue({
                    taxCode: info.mst,
                    name: info.name,
                    address: info.address,
                  });
                }}
              />
            </div>
            <Form.Item name="name" label={kind === 'customer' ? 'Tên khách hàng' : 'Tên nhà cung cấp'} rules={[{ required: true, message: 'Nhập tên đối tượng' }]}>
              <Input placeholder="Tên công ty hoặc cá nhân" />
            </Form.Item>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Form.Item name="phone" label="Số điện thoại">
                <Input placeholder="09..." />
              </Form.Item>
              <Form.Item name="email" label="Email">
                <Input placeholder="email@congty.vn" />
              </Form.Item>
            </div>
            <Form.Item name="address" label="Địa chỉ">
              <Input placeholder="Số nhà, đường, quận, tỉnh thành" />
            </Form.Item>
          </>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14, marginTop: 14 }}>
          <Button htmlType="button" disabled={saving} onClick={(e: React.MouseEvent) => { e.stopPropagation(); onClose(); }}>Hủy</Button>
          <Button type="primary" htmlType="submit" icon={<PlusOutlined />} loading={saving} disabled={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
            Lưu và chọn ngay
          </Button>
        </div>
      </Form>
      </div>
    </Modal>
  );
};
