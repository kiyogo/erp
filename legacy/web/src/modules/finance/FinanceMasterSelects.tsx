import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PlusOutlined } from '@ant-design/icons';
import { Button, Form, Input, Modal, Select, message } from '../../custom-ui';
import {
  chartOfAccountsApi,
  collectionsApi,
  CrmContact,
  CrmContactType,
  financeBankAccountsApi,
  FinanceBankAccount,
  shopSourcesApi,
  type ShopSourceRecord,
} from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { dataService, generateEntityUuid, resolveCanonicalEntityId } from '../../services/dataService';
import { createSystemCode } from '../../utils/systemCode';
import { ContactSelect } from '../crm/ContactSelect';

const safeTrim = (v: unknown) => String(v ?? '').trim();

const normalizeSearchText = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();

const matchOptionSearch = (input: string, option?: { label?: unknown; value?: unknown }) => {
  const q = normalizeSearchText(input);
  if (!q) return true;
  return (
    normalizeSearchText(option?.label).includes(q)
    || normalizeSearchText(option?.value).includes(q)
  );
};

export interface FinanceInventoryRecord {
  key: string;
  sku?: string;
  name: string;
  category?: string;
  unit?: string;
  stockQty?: number;
  unitPrice?: number;
  costPrice?: number;
  isService?: boolean;
  status?: string;
}

export interface OrgUnitRecord {
  key: string;
  code?: string;
  name?: string;
  unitName?: string;
  status?: string;
}

export interface PositionRecord {
  key: string;
  code?: string;
  name: string;
  isActive?: boolean;
}

export interface CoaAccountRecord {
  key: string;
  code: string;
  name: string;
  parentCode?: string;
  accountType?: string;
  isGroup?: boolean;
  status?: string;
}

export interface AssetItemRecord {
  key: string;
  id?: string;
  code?: string;
  assetCode?: string;
  name?: string;
  assetName?: string;
  serialNo?: string;
  serialNumber?: string;
  category?: string;
  department?: string;
  location?: string;
  currentLocation?: string;
  assignedTo?: string;
  assignedToId?: string;
  originalPrice?: number;
  accumulatedDepreciation?: number;
  depreciationMonths?: number;
  status?: string;
}

export interface CostingProjectRecord {
  key: string;
  code?: string;
  projectName?: string;
  name?: string;
  category?: string;
  type?: string;
  constructionSite?: string;
  customer?: string;
  status?: string;
}

const MODAL_FOOTER_STYLE: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 14,
  marginTop: 14,
};

const SQUARE_PLUS_STYLE: React.CSSProperties = {
  width: 32,
  height: 32,
  padding: 0,
  flexShrink: 0,
};

type BankSelectProps = {
  value?: string;
  onChange?: (value: string) => void;
  onSelectAccount?: (account?: FinanceBankAccount) => void;
  includePettyCash?: boolean;
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
  style?: React.CSSProperties;
};

/** Chọn tài khoản ngân hàng (hoặc quỹ tiền mặt) dùng chung toàn ERP, kèm nút + thêm nhanh theo quyền quản trị. */
export const BankAccountSelect: React.FC<BankSelectProps> = ({
  value,
  onChange,
  onSelectAccount,
  includePettyCash = false,
  allowClear = true,
  disabled = false,
  placeholder = 'Chọn tài khoản ngân hàng',
  style,
}) => {
  const { user } = useAuth();
  const canCreate = user?.role === 'ADMIN';
  const [accounts, setAccounts] = useState<FinanceBankAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await financeBankAccountsApi.getAll();
      setAccounts(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch {
      // Giữ trạng thái hiện có khi tạm lỗi kết nối
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const options = useMemo(() => {
    const base = accounts
      .filter((a) => !/ngừng|đóng|khóa/i.test(String(a.status || '')) || a.key === value)
      .map((a) => ({
        value: a.key,
        label: `${a.bankName} - ${a.accountNumber}${a.accountHolder ? ` (${a.accountHolder})` : ''}`,
      }));
    if (value && !base.some((o) => o.value === value) && !(includePettyCash && value === 'petty:Quỹ tiền mặt')) {
      base.unshift({ value, label: value });
    }
    if (includePettyCash) {
      return [
        { value: 'petty:Quỹ tiền mặt', label: 'Quỹ tiền mặt (TK 1111)' },
        ...base,
      ];
    }
    return base;
  }, [accounts, includePettyCash, value]);

  const handleSelect = (nextValue: string) => {
    const clean = safeTrim(nextValue);
    onChange?.(clean);
    onSelectAccount?.(accounts.find((a) => a.key === clean));
  };

  const handleQuickCreate = async (vals: Record<string, any>) => {
    const balance = Math.max(0, Math.round(Number(vals.balance || 0)));
    setSaving(true);
    try {
      const res = await financeBankAccountsApi.create({
        bankName: safeTrim(vals.bankName),
        accountNumber: safeTrim(vals.accountNumber),
        accountHolder: safeTrim(vals.accountHolder) || 'Công ty',
        branch: safeTrim(vals.branch) || 'Hội sở',
        legalEntity: safeTrim(vals.legalEntity) || 'KIYOVN',
        currency: 'VND',
        balance,
        status: 'Đang hoạt động',
      });
      const created = res.data?.account;
      await load();
      if (created?.key) {
        onChange?.(created.key);
        onSelectAccount?.(created);
      }
      message.success('Đã thêm tài khoản ngân hàng mới.');
      form.resetFields();
      setOpen(false);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể thêm nhanh tài khoản ngân hàng.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', ...style }}>
      <Select
        showSearch
        loading={loading && accounts.length === 0}
        allowClear={allowClear}
        disabled={disabled}
        value={value || undefined}
        placeholder={placeholder}
        onChange={(v) => handleSelect(v || '')}
        options={options}
        style={{ flex: 1, minWidth: 0 }}
        filterOption={matchOptionSearch}
      />
      {canCreate && !disabled && (
        <Button
          htmlType="button"
          className="ant-btn-square-icon"
          icon={<PlusOutlined />}
          aria-label="Thêm tài khoản ngân hàng"
          title="Thêm tài khoản ngân hàng"
          style={SQUARE_PLUS_STYLE}
          onClick={(e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            form.resetFields();
            form.setFieldsValue({ currency: 'VND', balance: 0, branch: 'Hội sở' });
            setOpen(true);
          }}
        />
      )}
      {canCreate && (
        <Modal
          open={open}
          title="Thêm tài khoản ngân hàng"
          onCancel={() => !saving && setOpen(false)}
          footer={null}
          confirmLoading={saving}
          maskClosable={!saving}
          destroyOnClose
        >
          <div onSubmit={(e) => e.stopPropagation()}>
            <Form form={form} layout="vertical" onFinish={handleQuickCreate}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <Form.Item name="bankName" label="Tên ngân hàng" rules={[{ required: true, message: 'Nhập tên ngân hàng' }]}>
                  <Input placeholder="Ví dụ: Vietcombank, MBBank, ACB" />
                </Form.Item>
                <Form.Item name="accountNumber" label="Số tài khoản" rules={[{ required: true, message: 'Nhập số tài khoản' }]}>
                  <Input placeholder="Ví dụ: 001100999888" />
                </Form.Item>
                <Form.Item name="accountHolder" label="Chủ tài khoản" rules={[{ required: true, message: 'Nhập chủ tài khoản' }]}>
                  <Input placeholder="Tên công ty hoặc chủ tài khoản" />
                </Form.Item>
                <Form.Item name="branch" label="Chi nhánh">
                  <Input placeholder="Chi nhánh mở tài khoản" />
                </Form.Item>
              </div>
              <Form.Item name="balance" label="Số dư đầu kỳ (VND)" rules={[{ required: true, message: 'Nhập số dư ban đầu' }]}>
                <Input type="number" min={0} step="1000" />
              </Form.Item>
              <div style={MODAL_FOOTER_STYLE}>
                <Button htmlType="button" disabled={saving} onClick={(e: React.MouseEvent) => { e.stopPropagation(); setOpen(false); }}>Hủy</Button>
                <Button type="primary" htmlType="submit" loading={saving} disabled={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu và chọn</Button>
              </div>
            </Form>
          </div>
        </Modal>
      )}
    </div>
  );
};

type InventorySelectProps = {
  value?: string;
  onChange?: (value: string) => void;
  onSelectItem?: (item?: FinanceInventoryRecord) => void;
  valueKey?: 'key' | 'sku' | 'name';
  allowWildcard?: boolean;
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
  style?: React.CSSProperties;
};

/** Chọn hàng hóa hoặc dịch vụ dùng chung từ Kho hàng, kèm nút + thêm nhanh theo quyền quản trị. */
export const InventoryItemSelect: React.FC<InventorySelectProps> = ({
  value,
  onChange,
  onSelectItem,
  valueKey = 'key',
  allowWildcard = false,
  allowClear = true,
  disabled = false,
  placeholder = 'Chọn hàng hóa, dịch vụ',
  style,
}) => {
  const { user } = useAuth();
  const canCreate = user?.role === 'ADMIN';
  const [items, setItems] = useState<FinanceInventoryRecord[]>(() =>
    (dataService.getGenericData('finance_inventory') as FinanceInventoryRecord[]) || [],
  );
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await dataService.refreshGenericData('finance_inventory');
      if (Array.isArray(rows)) setItems(rows as FinanceInventoryRecord[]);
    } catch {
      // Giữ cache hiện có
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return dataService.subscribe(() => {
      const cached = dataService.getGenericData('finance_inventory');
      if (Array.isArray(cached)) setItems(cached as FinanceInventoryRecord[]);
    });
  }, [load]);

  const pickVal = useCallback((item: FinanceInventoryRecord) => {
    if (valueKey === 'sku') return safeTrim(item.sku || item.key);
    if (valueKey === 'name') return safeTrim(item.name || item.key);
    return safeTrim(item.key);
  }, [valueKey]);

  const options = useMemo(() => {
    const base = items.map((item) => ({
      value: pickVal(item),
      label: `${item.sku ? `${item.sku} - ` : ''}${item.name}${item.unit ? ` (${item.unit})` : ''}`,
    }));
    if (allowWildcard) {
      base.unshift({ value: '*', label: '* - Toàn bộ hàng hóa, dịch vụ' });
    }
    if (value && !base.some((o) => o.value === value)) {
      base.unshift({ value, label: value });
    }
    return base;
  }, [items, pickVal, allowWildcard, value]);

  const handleQuickCreate = async (vals: Record<string, any>) => {
    setSaving(true);
    try {
      const sku = safeTrim(vals.sku).toUpperCase() || createSystemCode('HH');
      const payload = {
        key: generateEntityUuid(),
        sku,
        name: safeTrim(vals.name),
        unit: safeTrim(vals.unit) || 'Cái',
        unitPrice: Math.max(0, Math.round(Number(vals.unitPrice || 0))),
        stockQty: 0,
        category: safeTrim(vals.category) || 'Hàng hóa',
        warehouse: safeTrim(vals.warehouse) || 'Kho chính',
      };
      const created = (await dataService.createGenericRecord('finance_inventory', payload)) as FinanceInventoryRecord | undefined;
      await load();
      const picked = created || (payload as FinanceInventoryRecord);
      onChange?.(pickVal(picked));
      onSelectItem?.(picked);
      message.success(`Đã thêm mặt hàng ${picked.name}.`);
      form.resetFields();
      setOpen(false);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể thêm nhanh hàng hóa.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', ...style }}>
      <Select
        showSearch
        loading={loading && items.length === 0}
        allowClear={allowClear}
        disabled={disabled}
        value={value || undefined}
        placeholder={placeholder}
        onChange={(next) => {
          const clean = safeTrim(next);
          onChange?.(clean);
          onSelectItem?.(items.find((i) => pickVal(i) === clean || i.key === clean));
        }}
        options={options}
        style={{ flex: 1, minWidth: 0 }}
        filterOption={matchOptionSearch}
      />
      {canCreate && !disabled && (
        <Button
          htmlType="button"
          className="ant-btn-square-icon"
          icon={<PlusOutlined />}
          aria-label="Thêm hàng hóa hoặc dịch vụ"
          title="Thêm hàng hóa hoặc dịch vụ"
          style={SQUARE_PLUS_STYLE}
          onClick={(e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            form.resetFields();
            form.setFieldsValue({ unit: 'Cái', category: 'Hàng hóa', unitPrice: 0, warehouse: 'Kho chính' });
            setOpen(true);
          }}
        />
      )}
      {canCreate && (
        <Modal
          open={open}
          title="Thêm hàng hóa hoặc dịch vụ"
          onCancel={() => !saving && setOpen(false)}
          footer={null}
          confirmLoading={saving}
          maskClosable={!saving}
          destroyOnClose
        >
          <div onSubmit={(e) => e.stopPropagation()}>
            <Form form={form} layout="vertical" onFinish={handleQuickCreate}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 14 }}>
                <Form.Item name="sku" label="Mã hàng hóa">
                  <Input placeholder="Để trống hệ thống tự sinh mã" />
                </Form.Item>
                <Form.Item name="name" label="Tên hàng hóa hoặc dịch vụ" rules={[{ required: true, message: 'Nhập tên hàng hóa hoặc dịch vụ' }]}>
                  <Input placeholder="Ví dụ: Máy chủ VPS, Dịch vụ bảo trì" />
                </Form.Item>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <Form.Item name="unit" label="Đơn vị tính" rules={[{ required: true, message: 'Nhập đơn vị tính' }]}>
                  <Input placeholder="Cái, Gói, Tháng, Kg" />
                </Form.Item>
                <Form.Item name="category" label="Nhóm">
                  <Select
                    options={[
                      { value: 'Hàng hóa', label: 'Hàng hóa tồn kho' },
                      { value: 'Dịch vụ', label: 'Dịch vụ' },
                      { value: 'Nguyên vật liệu', label: 'Nguyên vật liệu' },
                      { value: 'Công cụ dụng cụ', label: 'Công cụ dụng cụ' },
                    ]}
                  />
                </Form.Item>
                <Form.Item name="unitPrice" label="Đơn giá vốn tham chiếu (VND)">
                  <Input type="number" min={0} step="1000" />
                </Form.Item>
                <Form.Item name="warehouse" label="Kho mặc định">
                  <Input placeholder="Kho chính" />
                </Form.Item>
              </div>
              <div style={MODAL_FOOTER_STYLE}>
                <Button htmlType="button" disabled={saving} onClick={(e: React.MouseEvent) => { e.stopPropagation(); setOpen(false); }}>Hủy</Button>
                <Button type="primary" htmlType="submit" loading={saving} disabled={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu và chọn</Button>
              </div>
            </Form>
          </div>
        </Modal>
      )}
    </div>
  );
};

type DepartmentSelectProps = {
  value?: string | string[];
  onChange?: (value: any) => void;
  onSelectDepartment?: (unit?: OrgUnitRecord) => void;
  onCreated?: (unit: OrgUnitRecord) => void;
  valueKey?: 'id' | 'name';
  multiple?: boolean;
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
  style?: React.CSSProperties;
};

/** Chọn phòng ban hoặc bộ phận từ Quản trị doanh nghiệp (business_org_units), kèm nút + thêm nhanh theo quyền quản trị. */
export const DepartmentSelect: React.FC<DepartmentSelectProps> = ({
  value,
  onChange,
  onSelectDepartment,
  onCreated,
  valueKey = 'name',
  multiple = false,
  allowClear = true,
  disabled = false,
  placeholder = 'Chọn phòng ban, bộ phận',
  style,
}) => {
  const { user } = useAuth();
  const canCreate = user?.role === 'ADMIN';
  const [units, setUnits] = useState<OrgUnitRecord[]>(() =>
    (dataService.getGenericData('business_org_units') as OrgUnitRecord[]) || [],
  );
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await dataService.refreshGenericData('business_org_units');
      if (Array.isArray(rows)) setUnits(rows as OrgUnitRecord[]);
    } catch {
      // Giữ cache hiện có
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return dataService.subscribe(() => {
      const cached = dataService.getGenericData('business_org_units');
      if (Array.isArray(cached)) setUnits(cached as OrgUnitRecord[]);
    });
  }, [load]);

  const selectedValues = useMemo(
    () => (multiple ? (Array.isArray(value) ? value.filter(Boolean) : (typeof value === 'string' && value ? value.split(',').map((s) => s.trim()).filter(Boolean) : [])) : (typeof value === 'string' && value ? [value] : [])),
    [multiple, value],
  );

  const options = useMemo(() => {
    const base = units
      .filter((u) => safeTrim(u.name || u.unitName || u.code || u.key))
      .map((u) => {
        const title = safeTrim(u.name || u.unitName || u.code || u.key);
        const optVal = valueKey === 'id' ? u.key : title;
        return {
          value: optVal,
          label: u.code ? `${u.code} - ${title}` : title,
        };
      });
    for (const v of selectedValues) {
      if (!base.some((o) => o.value === v)) base.unshift({ value: v, label: v });
    }
    return base;
  }, [units, valueKey, selectedValues]);

  const handleQuickCreate = async (vals: Record<string, any>) => {
    setSaving(true);
    try {
      const name = safeTrim(vals.name);
      const code = safeTrim(vals.code).toUpperCase() || createSystemCode('PB');
      const idKey = generateEntityUuid();
      const created = (await dataService.createGenericRecord('business_org_units', {
        key: idKey,
        code,
        name,
        status: 'Đang hoạt động',
      })) as OrgUnitRecord | undefined;
      await load();
      const record: OrgUnitRecord = created || { key: idKey, code, name, status: 'Đang hoạt động' };
      const pickedVal = valueKey === 'id' ? record.key : (record.name || name);
      if (multiple) {
        onChange?.(Array.from(new Set([...selectedValues, pickedVal])));
      } else {
        onChange?.(pickedVal);
        onSelectDepartment?.(record);
      }
      onCreated?.(record);
      message.success(`Đã thêm đơn vị ${name}.`);
      form.resetFields();
      setOpen(false);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể thêm nhanh phòng ban.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', ...style }}>
      <Select
        showSearch
        loading={loading && units.length === 0}
        mode={multiple ? 'multiple' : undefined}
        allowClear={allowClear}
        disabled={disabled}
        value={multiple ? selectedValues : (selectedValues[0] || undefined)}
        placeholder={placeholder}
        onChange={(v) => {
          if (multiple) {
            onChange?.(Array.isArray(v) ? v : []);
          } else {
            const clean = safeTrim(v);
            onChange?.(clean);
            const matched = units.find((u) => (valueKey === 'id' ? safeTrim(u.key) : safeTrim(u.name || u.unitName)) === clean || safeTrim(u.key) === clean);
            onSelectDepartment?.(matched);
          }
        }}
        options={options}
        style={{ flex: 1, minWidth: 0 }}
        filterOption={matchOptionSearch}
      />
      {canCreate && !disabled && (
        <Button
          htmlType="button"
          className="ant-btn-square-icon"
          icon={<PlusOutlined />}
          aria-label="Thêm phòng ban"
          title="Thêm phòng ban"
          style={SQUARE_PLUS_STYLE}
          onClick={(e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            form.resetFields();
            setOpen(true);
          }}
        />
      )}
      {canCreate && (
        <Modal
          open={open}
          title="Thêm phòng ban hoặc bộ phận"
          onCancel={() => !saving && setOpen(false)}
          footer={null}
          confirmLoading={saving}
          maskClosable={!saving}
          destroyOnClose
        >
          <div onSubmit={(e) => e.stopPropagation()}>
            <Form form={form} layout="vertical" onFinish={handleQuickCreate}>
              <Form.Item name="code" label="Mã đơn vị">
                <Input placeholder="Ví dụ: KT, KD, KHO" />
              </Form.Item>
              <Form.Item name="name" label="Tên phòng ban" rules={[{ required: true, message: 'Nhập tên phòng ban' }]}>
                <Input placeholder="Ví dụ: Phòng Tài chính Kế toán" />
              </Form.Item>
              <div style={MODAL_FOOTER_STYLE}>
                <Button htmlType="button" disabled={saving} onClick={(e: React.MouseEvent) => { e.stopPropagation(); setOpen(false); }}>Hủy</Button>
                <Button type="primary" htmlType="submit" loading={saving} disabled={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu và chọn</Button>
              </div>
            </Form>
          </div>
        </Modal>
      )}
    </div>
  );
};

type PositionSelectProps = {
  value?: string | string[];
  onChange?: (value: any) => void;
  onCreated?: (position: PositionRecord) => void;
  multiple?: boolean;
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
  style?: React.CSSProperties;
};

/** Chọn chức danh dùng chung từ danh mục dropdown_positions, kèm nút + thêm nhanh theo quyền quản trị. */
export const PositionSelect: React.FC<PositionSelectProps> = ({
  value,
  onChange,
  onCreated,
  multiple = false,
  allowClear = true,
  disabled = false,
  placeholder = 'Chọn chức danh',
  style,
}) => {
  const { user } = useAuth();
  const canCreate = user?.role === 'ADMIN';
  const [positions, setPositions] = useState<PositionRecord[]>(() =>
    (dataService.getGenericData('dropdown_positions') as PositionRecord[]) || [],
  );
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await dataService.refreshGenericData('dropdown_positions');
      if (Array.isArray(rows)) setPositions(rows as PositionRecord[]);
    } catch {
      // Giữ cache hiện có
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return dataService.subscribe(() => {
      const cached = dataService.getGenericData('dropdown_positions');
      if (Array.isArray(cached)) setPositions(cached as PositionRecord[]);
    });
  }, [load]);

  const selectedValues = useMemo(
    () => (multiple ? (Array.isArray(value) ? value.filter(Boolean) : (typeof value === 'string' && value ? value.split(',').map((s) => s.trim()).filter(Boolean) : [])) : (typeof value === 'string' && value ? [value] : [])),
    [multiple, value],
  );

  const options = useMemo(() => {
    const base = positions
      .filter((p) => p.isActive !== false && safeTrim(p.name))
      .map((p) => ({
        value: safeTrim(p.name),
        label: p.code ? `${p.code} - ${safeTrim(p.name)}` : safeTrim(p.name),
      }));
    for (const v of selectedValues) {
      if (!base.some((o) => o.value === v)) base.unshift({ value: v, label: v });
    }
    return base;
  }, [positions, selectedValues]);

  const handleQuickCreate = async (vals: Record<string, any>) => {
    setSaving(true);
    try {
      const name = safeTrim(vals.name);
      const code = safeTrim(vals.code).toUpperCase() || createSystemCode('CD');
      const idKey = generateEntityUuid();
      const created = (await dataService.createGenericRecord('dropdown_positions', {
        key: idKey,
        code,
        name,
        isActive: true,
      })) as PositionRecord | undefined;
      await load();
      const record: PositionRecord = created || { key: idKey, code, name, isActive: true };
      const pickedVal = safeTrim(record.name || name);
      if (multiple) {
        onChange?.(Array.from(new Set([...selectedValues, pickedVal])));
      } else {
        onChange?.(pickedVal);
      }
      onCreated?.(record);
      message.success(`Đã thêm chức danh ${name}.`);
      form.resetFields();
      setOpen(false);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể thêm chức danh.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', ...style }}>
      <Select
        showSearch
        loading={loading && positions.length === 0}
        mode={multiple ? 'multiple' : undefined}
        allowClear={allowClear}
        disabled={disabled}
        value={multiple ? selectedValues : (selectedValues[0] || undefined)}
        placeholder={placeholder}
        onChange={(v) => {
          if (multiple) onChange?.(Array.isArray(v) ? v : []);
          else onChange?.(safeTrim(v));
        }}
        options={options}
        style={{ flex: 1, minWidth: 0 }}
        filterOption={matchOptionSearch}
      />
      {canCreate && !disabled && (
        <Button
          htmlType="button"
          className="ant-btn-square-icon"
          icon={<PlusOutlined />}
          aria-label="Thêm chức danh"
          title="Thêm chức danh"
          style={SQUARE_PLUS_STYLE}
          onClick={(e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            form.resetFields();
            setOpen(true);
          }}
        />
      )}
      {canCreate && (
        <Modal
          open={open}
          title="Thêm chức danh"
          onCancel={() => !saving && setOpen(false)}
          footer={null}
          confirmLoading={saving}
          maskClosable={!saving}
          destroyOnClose
        >
          <div onSubmit={(e) => e.stopPropagation()}>
            <Form form={form} layout="vertical" onFinish={handleQuickCreate}>
              <Form.Item name="code" label="Mã chức danh">
                <Input placeholder="Ví dụ: KTT, NVKD" />
              </Form.Item>
              <Form.Item name="name" label="Tên chức danh" rules={[{ required: true, message: 'Nhập tên chức danh' }]}>
                <Input placeholder="Ví dụ: Kế toán trưởng" />
              </Form.Item>
              <div style={MODAL_FOOTER_STYLE}>
                <Button htmlType="button" disabled={saving} onClick={(e: React.MouseEvent) => { e.stopPropagation(); setOpen(false); }}>Hủy</Button>
                <Button type="primary" htmlType="submit" loading={saving} disabled={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu và chọn</Button>
              </div>
            </Form>
          </div>
        </Modal>
      )}
    </div>
  );
};

type CoaSelectProps = {
  value?: string | string[];
  onChange?: (value: any) => void;
  leafOnly?: boolean;
  multiple?: boolean;
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
  style?: React.CSSProperties;
};

/** Chọn tài khoản kế toán chuẩn từ Hệ thống tài khoản hiện hành, kèm nút + thêm nhanh tài khoản chi tiết theo quyền quản trị. */
export const CoaAccountSelect: React.FC<CoaSelectProps> = ({
  value,
  onChange,
  leafOnly = true,
  multiple = false,
  allowClear = true,
  disabled = false,
  placeholder = 'Chọn tài khoản kế toán',
  style,
}) => {
  const { user } = useAuth();
  const canCreate = user?.role === 'ADMIN';
  const [accounts, setAccounts] = useState<CoaAccountRecord[]>(() =>
    (dataService.getGenericData('finance_chart_of_accounts') as CoaAccountRecord[]) || [],
  );
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importingTemplate, setImportingTemplate] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await dataService.refreshGenericData('finance_chart_of_accounts');
      if (Array.isArray(rows)) setAccounts(rows as CoaAccountRecord[]);
    } catch {
      // Giữ cache hiện có
    } finally {
      setLoading(false);
    }
  }, []);

  const handleImportStandardChart = async () => {
    setImportingTemplate(true);
    try {
      const { data } = await chartOfAccountsApi.importTemplate();
      await load();
      message.success(`Đã nạp ${data.createdCount} tài khoản kế toán chuẩn (${data.template?.name || 'Hệ thống tài khoản'}).`);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể nạp danh mục tài khoản chuẩn.');
    } finally {
      setImportingTemplate(false);
    }
  };

  useEffect(() => {
    void load();
    return dataService.subscribe(() => {
      const cached = dataService.getGenericData('finance_chart_of_accounts');
      if (Array.isArray(cached)) setAccounts(cached as CoaAccountRecord[]);
    });
  }, [load]);

  const selectedValues = useMemo(
    () => (multiple ? (Array.isArray(value) ? value.filter(Boolean) : (typeof value === 'string' && value ? value.split(',').map((s) => s.trim()).filter(Boolean) : [])) : (typeof value === 'string' && value ? [value] : [])),
    [multiple, value],
  );

  const parentCodes = useMemo(() => {
    const set = new Set<string>();
    for (const acc of accounts) {
      const p = safeTrim(acc.parentCode);
      if (p) set.add(p);
    }
    return set;
  }, [accounts]);

  const allParentOptions = useMemo(
    () =>
      accounts
        .filter((a) => !/ngừng|khóa/i.test(String(a.status || '')))
        .sort((a, b) => String(a.code).localeCompare(String(b.code)))
        .map((a) => ({ value: a.code, label: `${a.code} - ${a.name}` })),
    [accounts],
  );

  const options = useMemo(() => {
    const base = accounts
      .filter((a) => !/ngừng|khóa/i.test(String(a.status || '')) || selectedValues.includes(a.code))
      .filter((a) => !leafOnly || (!a.isGroup && !parentCodes.has(a.code)) || selectedValues.includes(a.code))
      .sort((a, b) => String(a.code).localeCompare(String(b.code)))
      .map((a) => ({
        value: a.code,
        label: `${a.code} - ${a.name}`,
      }));
    for (const v of selectedValues) {
      if (!base.some((o) => o.value === v)) base.unshift({ value: v, label: v });
    }
    return base;
  }, [accounts, leafOnly, parentCodes, selectedValues]);

  const handleQuickCreate = async (vals: Record<string, any>) => {
    setSaving(true);
    try {
      const code = safeTrim(vals.code);
      await chartOfAccountsApi.create({
        key: code,
        code,
        name: safeTrim(vals.name),
        parentCode: safeTrim(vals.parentCode),
        accountType: vals.accountType || 'Tài sản',
        status: 'Đang sử dụng',
      });
      await load();
      if (multiple) {
        onChange?.(Array.from(new Set([...selectedValues, code])));
      } else {
        onChange?.(code);
      }
      message.success(`Đã thêm tài khoản ${code}.`);
      form.resetFields();
      setOpen(false);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể thêm tài khoản kế toán.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', ...style }}>
      <Select
        showSearch
        loading={loading && accounts.length === 0}
        mode={multiple ? 'multiple' : undefined}
        allowClear={allowClear}
        disabled={disabled}
        value={multiple ? selectedValues : (selectedValues[0] || undefined)}
        placeholder={placeholder}
        onChange={(v) => {
          if (multiple) onChange?.(Array.isArray(v) ? v : []);
          else onChange?.(safeTrim(v));
        }}
        options={options}
        style={{ flex: 1, minWidth: 0 }}
        filterOption={matchOptionSearch}
      />
      {canCreate && !disabled && (
        <Button
          htmlType="button"
          className="ant-btn-square-icon"
          icon={<PlusOutlined />}
          aria-label="Thêm tài khoản kế toán"
          title="Thêm tài khoản chi tiết"
          style={SQUARE_PLUS_STYLE}
          onClick={(e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            form.resetFields();
            form.setFieldsValue({ accountType: 'Chi phí' });
            setOpen(true);
          }}
        />
      )}
      {canCreate && (
        <Modal
          open={open}
          title="Thêm tài khoản kế toán chi tiết"
          onCancel={() => !saving && setOpen(false)}
          footer={null}
          confirmLoading={saving}
          maskClosable={!saving}
          destroyOnClose
        >
          <div onSubmit={(e) => e.stopPropagation()}>
            {accounts.length === 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Danh mục tài khoản sổ cái hiện chưa được nạp.</span>
                <Button
                  htmlType="button"
                  type="primary"
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  loading={importingTemplate}
                  onClick={() => void handleImportStandardChart()}
                >
                  Nạp danh mục chuẩn
                </Button>
              </div>
            )}
            <Form form={form} layout="vertical" onFinish={handleQuickCreate}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 14 }}>
                <Form.Item name="code" label="Số hiệu tài khoản" rules={[{ required: true, message: 'Nhập số hiệu tài khoản' }]}>
                  <Input placeholder="Ví dụ: 64271, 1311" />
                </Form.Item>
                <Form.Item name="name" label="Tên tài khoản" rules={[{ required: true, message: 'Nhập tên tài khoản' }]}>
                  <Input placeholder="Ví dụ: Chi phí thuê máy chủ" />
                </Form.Item>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <Form.Item name="parentCode" label="Tài khoản cấp trên">
                  <Select
                    showSearch
                    allowClear
                    placeholder="Chọn tài khoản cấp trên"
                    options={allParentOptions}
                    filterOption={matchOptionSearch}
                  />
                </Form.Item>
                <Form.Item name="accountType" label="Loại tài khoản">
                  <Select
                    options={[
                      { value: 'Tài sản', label: 'Tài sản' },
                      { value: 'Nợ phải trả', label: 'Nợ phải trả' },
                      { value: 'Vốn chủ sở hữu', label: 'Vốn chủ sở hữu' },
                      { value: 'Doanh thu', label: 'Doanh thu' },
                      { value: 'Chi phí', label: 'Chi phí' },
                    ]}
                  />
                </Form.Item>
              </div>
              <div style={MODAL_FOOTER_STYLE}>
                <Button htmlType="button" disabled={saving} onClick={(e: React.MouseEvent) => { e.stopPropagation(); setOpen(false); }}>Hủy</Button>
                <Button type="primary" htmlType="submit" loading={saving} disabled={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu và chọn</Button>
              </div>
            </Form>
          </div>
        </Modal>
      )}
    </div>
  );
};

type AssetSelectProps = {
  value?: string;
  onChange?: (value: string) => void;
  onSelectAsset?: (asset?: AssetItemRecord) => void;
  onCreated?: (asset: AssetItemRecord) => void;
  filter?: (asset: AssetItemRecord) => boolean;
  valueKey?: 'key' | 'code' | 'name';
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
  style?: React.CSSProperties;
};

/** Chọn tài sản từ danh mục asset_items, kèm nút + thêm nhanh tài sản theo quyền quản trị. */
export const AssetSelect: React.FC<AssetSelectProps> = ({
  value,
  onChange,
  onSelectAsset,
  onCreated,
  filter,
  valueKey = 'code',
  allowClear = true,
  disabled = false,
  placeholder = 'Chọn tài sản',
  style,
}) => {
  const { user } = useAuth();
  const canCreate = user?.role === 'ADMIN';
  const [assets, setAssets] = useState<AssetItemRecord[]>(() =>
    (dataService.getGenericData('asset_items') as AssetItemRecord[]) || [],
  );
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await dataService.refreshGenericData('asset_items');
      if (Array.isArray(rows)) setAssets(rows as AssetItemRecord[]);
    } catch {
      // Giữ cache hiện có
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return dataService.subscribe(() => {
      const cached = dataService.getGenericData('asset_items');
      if (Array.isArray(cached)) setAssets(cached as AssetItemRecord[]);
    });
  }, [load]);

  const pickVal = useCallback((asset: AssetItemRecord) => {
    if (valueKey === 'key') return safeTrim(asset.key);
    if (valueKey === 'name') return safeTrim(asset.name || asset.code || asset.key);
    return safeTrim(asset.code || asset.key);
  }, [valueKey]);

  const options = useMemo(() => {
    const visible = filter ? assets.filter((a) => filter(a) || pickVal(a) === value) : assets;
    const base = visible.map((a) => ({
      value: pickVal(a),
      label: `${a.code ? `${a.code} - ` : ''}${a.name || a.key}${a.department ? ` (${a.department})` : ''}`,
    }));
    if (value && !base.some((o) => o.value === value)) {
      base.unshift({ value, label: value });
    }
    return base;
  }, [assets, filter, pickVal, value]);

  const handleQuickCreate = async (vals: Record<string, any>) => {
    setSaving(true);
    try {
      const code = safeTrim(vals.code).toUpperCase() || createSystemCode('TS');
      const name = safeTrim(vals.name);
      const originalPrice = Math.max(0, Math.round(Number(vals.originalPrice || 0)));
      const depMonths = Math.max(1, Math.round(Number(vals.depreciationMonths || 36)));
      const payload = {
        key: generateEntityUuid(),
        code,
        name,
        category: safeTrim(vals.category) || 'Thiết bị văn phòng',
        department: safeTrim(vals.department),
        originalPrice,
        depreciationMonths: depMonths,
        accumulatedDepreciation: 0,
        netBookValue: originalPrice,
        status: 'Trong kho',
      };
      const createdRes = await collectionsApi.create('asset_items', payload);
      await load();
      const createdAsset = (createdRes.data?.record as AssetItemRecord | undefined) || payload;
      onChange?.(pickVal(createdAsset));
      onSelectAsset?.(createdAsset);
      onCreated?.(createdAsset);
      message.success(`Đã thêm tài sản ${name}.`);
      form.resetFields();
      setOpen(false);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể thêm nhanh tài sản.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', ...style }}>
      <Select
        showSearch
        loading={loading && assets.length === 0}
        allowClear={allowClear}
        disabled={disabled}
        value={value || undefined}
        placeholder={placeholder}
        onChange={(next) => {
          const clean = safeTrim(next);
          onChange?.(clean);
          onSelectAsset?.(assets.find((a) => pickVal(a) === clean || a.key === clean));
        }}
        options={options}
        style={{ flex: 1, minWidth: 0 }}
        filterOption={matchOptionSearch}
      />
      {canCreate && !disabled && (
        <Button
          htmlType="button"
          className="ant-btn-square-icon"
          icon={<PlusOutlined />}
          aria-label="Thêm tài sản"
          title="Thêm tài sản"
          style={SQUARE_PLUS_STYLE}
          onClick={(e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            form.resetFields();
            form.setFieldsValue({ code: createSystemCode('TS'), depreciationMonths: 36, originalPrice: 0 });
            setOpen(true);
          }}
        />
      )}
      {canCreate && (
        <Modal
          open={open}
          title="Thêm tài sản"
          onCancel={() => !saving && setOpen(false)}
          footer={null}
          confirmLoading={saving}
          maskClosable={!saving}
          destroyOnClose
        >
          <div onSubmit={(e) => e.stopPropagation()}>
            <Form form={form} layout="vertical" onFinish={handleQuickCreate}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 14 }}>
                <Form.Item name="code" label="Mã tài sản" rules={[{ required: true, message: 'Nhập mã tài sản' }]}>
                  <Input placeholder="Ví dụ: TS-2026-001" />
                </Form.Item>
                <Form.Item name="name" label="Tên tài sản" rules={[{ required: true, message: 'Nhập tên tài sản' }]}>
                  <Input placeholder="Ví dụ: Máy tính xách tay, Máy chủ" />
                </Form.Item>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <Form.Item name="category" label="Nhóm tài sản">
                  <Input placeholder="Thiết bị văn phòng, Máy móc" />
                </Form.Item>
                <Form.Item name="department" label="Phòng ban quản lý">
                  <DepartmentSelect placeholder="Chọn phòng ban" />
                </Form.Item>
                <Form.Item name="originalPrice" label="Nguyên giá (VND)">
                  <Input type="number" min={0} step="1000" />
                </Form.Item>
                <Form.Item name="depreciationMonths" label="Số tháng khấu hao">
                  <Input type="number" min={1} />
                </Form.Item>
              </div>
              <div style={MODAL_FOOTER_STYLE}>
                <Button htmlType="button" disabled={saving} onClick={(e: React.MouseEvent) => { e.stopPropagation(); setOpen(false); }}>Hủy</Button>
                <Button type="primary" htmlType="submit" loading={saving} disabled={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu và chọn</Button>
              </div>
            </Form>
          </div>
        </Modal>
      )}
    </div>
  );
};

type ProjectSelectProps = {
  value?: string;
  onChange?: (value: string) => void;
  onSelectProject?: (project?: CostingProjectRecord) => void;
  valueKey?: 'key' | 'code' | 'name';
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
  style?: React.CSSProperties;
};

/** Chọn công trình, dự án hoặc đối tượng tập hợp chi phí từ finance_costing, kèm nút + thêm nhanh theo quyền quản trị. */
export const ProjectSelect: React.FC<ProjectSelectProps> = ({
  value,
  onChange,
  onSelectProject,
  valueKey = 'code',
  allowClear = true,
  disabled = false,
  placeholder = 'Chọn dự án hoặc công trình',
  style,
}) => {
  const { user } = useAuth();
  const canCreate = user?.role === 'ADMIN';
  const [projects, setProjects] = useState<CostingProjectRecord[]>(() =>
    (dataService.getGenericData('finance_costing') as CostingProjectRecord[]) || [],
  );
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await dataService.refreshGenericData('finance_costing');
      if (Array.isArray(rows)) setProjects(rows as CostingProjectRecord[]);
    } catch {
      // Giữ cache hiện có
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return dataService.subscribe(() => {
      const cached = dataService.getGenericData('finance_costing');
      if (Array.isArray(cached)) setProjects(cached as CostingProjectRecord[]);
    });
  }, [load]);

  const pickVal = useCallback((proj: CostingProjectRecord) => {
    if (valueKey === 'key') return safeTrim(proj.key);
    if (valueKey === 'name') return safeTrim(proj.projectName || proj.name || proj.code || proj.key);
    return safeTrim(proj.code || proj.key);
  }, [valueKey]);

  const options = useMemo(() => {
    const base = projects.map((p) => ({
      value: pickVal(p),
      label: `${p.code ? `${p.code} - ` : ''}${p.projectName || p.name || p.key}`,
    }));
    if (value && !base.some((o) => o.value === value)) {
      base.unshift({ value, label: value });
    }
    return base;
  }, [projects, pickVal, value]);

  const handleQuickCreate = async (vals: Record<string, any>) => {
    setSaving(true);
    try {
      const code = safeTrim(vals.code).toUpperCase() || createSystemCode('DA');
      const name = safeTrim(vals.name);
      const category = safeTrim(vals.category) || 'Công trình thi công';
      const constructionSite = safeTrim(vals.constructionSite) || (category === 'Công trình thi công' ? 'Trụ sở chính' : '');
      const payload = {
        key: code,
        code,
        projectName: name,
        category,
        ...(constructionSite ? { constructionSite } : {}),
        status: 'Đang thực hiện',
        revenue: 0,
        materialCost: 0,
        directLabor: 0,
        infrastructureCost: 0,
        softwareLicense: 0,
        overheadCost: 0,
      };
      const created = (await dataService.createGenericRecord('finance_costing', payload)) as CostingProjectRecord | undefined;
      await load();
      const record: CostingProjectRecord = { ...(created || payload), name: (created?.projectName || name) };
      onChange?.(pickVal(record));
      onSelectProject?.(record);
      message.success(`Đã thêm dự án ${name}.`);
      form.resetFields();
      setOpen(false);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể thêm nhanh dự án.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', ...style }}>
      <Select
        showSearch
        loading={loading && projects.length === 0}
        allowClear={allowClear}
        disabled={disabled}
        value={value || undefined}
        placeholder={placeholder}
        onChange={(next) => {
          const clean = safeTrim(next);
          onChange?.(clean);
          onSelectProject?.(projects.find((p) => pickVal(p) === clean || p.key === clean));
        }}
        options={options}
        style={{ flex: 1, minWidth: 0 }}
        filterOption={matchOptionSearch}
      />
      {canCreate && !disabled && (
        <Button
          htmlType="button"
          className="ant-btn-square-icon"
          icon={<PlusOutlined />}
          aria-label="Thêm dự án hoặc công trình"
          title="Thêm dự án hoặc công trình"
          style={SQUARE_PLUS_STYLE}
          onClick={(e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            form.resetFields();
            form.setFieldsValue({ code: createSystemCode('DA'), category: 'Công trình thi công', constructionSite: 'Trụ sở chính' });
            setOpen(true);
          }}
        />
      )}
      {canCreate && (
        <Modal
          open={open}
          title="Thêm dự án hoặc công trình"
          onCancel={() => !saving && setOpen(false)}
          footer={null}
          confirmLoading={saving}
          maskClosable={!saving}
          destroyOnClose
        >
          <div onSubmit={(e) => e.stopPropagation()}>
            <Form form={form} layout="vertical" onFinish={handleQuickCreate}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 14 }}>
                <Form.Item name="code" label="Mã dự án" rules={[{ required: true, message: 'Nhập mã dự án' }]}>
                  <Input placeholder="Ví dụ: DA-2026-01" />
                </Form.Item>
                <Form.Item name="name" label="Tên dự án hoặc công trình" rules={[{ required: true, message: 'Nhập tên dự án' }]}>
                  <Input placeholder="Ví dụ: Triển khai hạ tầng hệ thống" />
                </Form.Item>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <Form.Item name="category" label="Phân loại" rules={[{ required: true, message: 'Chọn phân loại' }]}>
                  <Select
                    options={[
                      { value: 'Công trình thi công', label: 'Công trình thi công' },
                      { value: 'Hợp đồng kinh tế B2B', label: 'Hợp đồng kinh tế B2B' },
                      { value: 'Đơn đặt hàng (Job-Order)', label: 'Đơn đặt hàng (Job-Order)' },
                      { value: 'Dịch vụ duy trì SLA', label: 'Dịch vụ duy trì SLA' },
                    ]}
                  />
                </Form.Item>
                <Form.Item name="constructionSite" label="Địa điểm công trình">
                  <Input placeholder="Ví dụ: Trụ sở chính, Khu CNC Hòa Lạc" />
                </Form.Item>
              </div>
              <div style={MODAL_FOOTER_STYLE}>
                <Button htmlType="button" disabled={saving} onClick={(e: React.MouseEvent) => { e.stopPropagation(); setOpen(false); }}>Hủy</Button>
                <Button type="primary" htmlType="submit" loading={saving} disabled={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu và chọn</Button>
              </div>
            </Form>
          </div>
        </Modal>
      )}
    </div>
  );
};

type PartnerNameFieldProps = {
  type?: CrmContactType;
  value?: string;
  onChange?: (name: string, contact?: CrmContact) => void;
  onSelectContact?: (contact?: CrmContact) => void;
  placeholder?: string;
  disabled?: boolean;
  allowClear?: boolean;
  allowWalkIn?: boolean;
  style?: React.CSSProperties;
};

/**
 * Ô chọn đối tượng (khách hàng, nhà cung cấp, đối tác) cho các biểu mẫu lưu tên kèm tham chiếu CRM chuẩn.
 * Chọn từ danh bạ CRM kèm nút + tạo mới dùng chung; hỗ trợ chế độ khách lẻ khi biểu mẫu cho phép.
 */
export const PartnerNameField: React.FC<PartnerNameFieldProps> = ({
  type = 'supplier',
  value,
  onChange,
  onSelectContact,
  placeholder,
  disabled = false,
  allowClear = true,
  allowWalkIn = false,
  style,
}) => {
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [selectedName, setSelectedName] = useState<string | undefined>(undefined);
  const [walkInMode, setWalkInMode] = useState(false);

  // Sync internal selectedId whenever parent form resets or switches records (Edit -> Create New / Edit A -> Edit B)
  useEffect(() => {
    const trimmed = safeTrim(value);
    if (!trimmed) {
      setSelectedId(undefined);
      setSelectedName(undefined);
      setWalkInMode(false);
      return;
    }
    if (selectedName && trimmed !== selectedName && trimmed !== selectedId) {
      setSelectedId(undefined);
      setSelectedName(undefined);
    }
  }, [value, selectedId, selectedName]);

  const effectiveContactValue = (selectedId && (!value || safeTrim(value) === selectedName || safeTrim(value) === selectedId))
    ? selectedId
    : (safeTrim(value) || undefined);

  if (allowWalkIn && walkInMode) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', ...style }}>
        <Input
          disabled={disabled}
          value={value || ''}
          placeholder={placeholder || 'Nhập tên khách lẻ hoặc đơn vị bên ngoài'}
          onChange={(e) => {
            setSelectedId(undefined);
            setSelectedName(undefined);
            onChange?.(e.target.value, undefined);
            onSelectContact?.(undefined);
          }}
          style={{ flex: 1, minWidth: 0 }}
        />
        {!disabled && (
          <Button
            htmlType="button"
            onClick={(e: React.MouseEvent) => {
              e.preventDefault();
              e.stopPropagation();
              setWalkInMode(false);
            }}
          >
            Chọn danh bạ
          </Button>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', ...style }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <ContactSelect
          type={type}
          value={effectiveContactValue}
          allowClear={allowClear}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(nextId, contact) => {
            if (!nextId) {
              setSelectedId(undefined);
              setSelectedName(undefined);
              onChange?.('', undefined);
              onSelectContact?.(undefined);
              return;
            }
            const canonical = contact ? resolveCanonicalEntityId(contact) : safeTrim(nextId);
            const name = contact ? safeTrim(contact.name) : safeTrim(nextId);
            setSelectedId(canonical);
            setSelectedName(name);
            onChange?.(name, contact);
            onSelectContact?.(contact);
          }}
        />
      </div>
      {allowWalkIn && !disabled && (
        <Button
          htmlType="button"
          title="Nhập tên khách lẻ hoặc đơn vị không có trong danh bạ"
          onClick={(e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            setWalkInMode(true);
          }}
        >
          Khách lẻ
        </Button>
      )}
    </div>
  );
};

export interface ShopSourceSelectProps {
  value?: string;
  onChange?: (shopId: string, shop?: ShopSourceRecord) => void;
  companyId?: string;
  placeholder?: string;
  allowClear?: boolean;
  disabled?: boolean;
  style?: React.CSSProperties;
}

export const ShopSourceSelect: React.FC<ShopSourceSelectProps> = ({
  value,
  onChange,
  companyId = '',
  placeholder = 'Chọn cửa hàng / nguồn thu',
  allowClear = true,
  disabled = false,
  style,
}) => {
  const { user } = useAuth();
  const canCreate = user?.role === 'ADMIN' || Boolean(user?.delegatedPermissions?.finance?.create);
  const [shops, setShops] = useState<ShopSourceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedOrgUnitName, setSelectedOrgUnitName] = useState('');
  const [quickPayPrefix, setQuickPayPrefix] = useState('');
  const [quickPayTo, setQuickPayTo] = useState(10);
  const [quickPayType, setQuickPayType] = useState<'digits' | 'alphanumeric' | 'letters'>('digits');
  const [createForm] = Form.useForm();

  const loadShops = useCallback(async () => {
    setLoading(true);
    try {
      const res = await shopSourcesApi.list({ companyId: companyId || undefined, status: 'active' });
      setShops(Array.isArray(res.data?.shops) ? res.data.shops : []);
    } catch {
      setShops([]);
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadShops();
  }, [loadShops]);

  const handleQuickCreate = async (vals: any) => {
    setSaving(true);
    try {
      const code = safeTrim(vals.code).toUpperCase();
      const name = safeTrim(vals.name);
      const { data } = await shopSourcesApi.create({
        companyId: companyId || '',
        orgUnitId: safeTrim(vals.orgUnitId),
        orgUnitName: safeTrim(selectedOrgUnitName),
        code,
        name,
        channelType: vals.channelType || 'web',
        platform: safeTrim(vals.platform),
        defaultItemName: safeTrim(vals.defaultItemName),
        defaultItemCode: safeTrim(vals.defaultItemCode),
        defaultUnit: safeTrim(vals.defaultUnit) || 'Lần',
        defaultVatRate: vals.defaultVatRate !== undefined && vals.defaultVatRate !== '' ? Number(vals.defaultVatRate) : 10,
        defaultRevenueAccount: safeTrim(vals.defaultRevenueAccount) || '511',
        paymentCodePrefix: safeTrim(vals.paymentCodePrefix).toUpperCase(),
        paymentCodeSuffixFrom: Number(vals.paymentCodeSuffixFrom ?? 3) || 3,
        paymentCodeSuffixTo: Number(vals.paymentCodeSuffixTo ?? 10) || 10,
        paymentCodeSuffixType: (vals.paymentCodeSuffixType || 'digits') as 'digits' | 'alphanumeric' | 'letters',
      });
      const created = data.shop;
      setShops((prev) => [...prev.filter((s) => s.id !== created.id), created]);
      onChange?.(created.id, created);
      createForm.resetFields();
      setSelectedOrgUnitName('');
      setCreateOpen(false);
      message.success(`Đã tạo nguồn thu ${created.code} và chọn tự động.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể tạo nguồn thu.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', ...style }}>
        <Select
          showSearch
          allowClear={allowClear}
          disabled={disabled}
          loading={loading}
          placeholder={placeholder}
          value={value || undefined}
          style={{ flex: 1, minWidth: 0 }}
          filterOption={matchOptionSearch}
          onChange={(nextVal: string) => {
            const matched = shops.find((s) => s.id === nextVal);
            onChange?.(nextVal || '', matched);
          }}
          options={shops.map((s) => ({
            value: s.id,
            label: `${s.code} - ${s.name}${s.orgUnitName ? ` (${s.orgUnitName})` : ''}`,
          }))}
        />
        {canCreate && !disabled && (
          <Button
            className="ant-btn-square-icon"
            htmlType="button"
            aria-label="Thêm nguồn thu mới"
            title="Thêm nguồn thu mới"
            icon={<PlusOutlined />}
            onClick={(e: React.MouseEvent) => {
              e.preventDefault();
              e.stopPropagation();
              createForm.resetFields();
              setSelectedOrgUnitName('');
              setQuickPayPrefix('');
              setQuickPayTo(10);
              setQuickPayType('digits');
              createForm.setFieldsValue({
                channelType: 'web',
                defaultRevenueAccount: '511',
                defaultUnit: 'Lần',
                defaultVatRate: '10',
                paymentCodePrefix: '',
                paymentCodeSuffixFrom: 3,
                paymentCodeSuffixTo: 10,
                paymentCodeSuffixType: 'digits',
              });
              setCreateOpen(true);
            }}
          />
        )}
      </div>
      <Modal
        open={createOpen}
        title="Thêm Nguồn thu"
        width={640}
        onCancel={() => setCreateOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setCreateOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              loading={saving}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void createForm.submit()}
            >
              Lưu và chọn
            </Button>
          </div>
        }
      >
        <Form form={createForm} layout="vertical" onFinish={handleQuickCreate}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="code" label="Mã nguồn thu" rules={[{ required: true, message: 'Nhập mã nguồn thu' }]}>
              <Input placeholder="Ví dụ: KISHOP" maxLength={40} />
            </Form.Item>
            <Form.Item name="name" label="Tên hiển thị" rules={[{ required: true, message: 'Nhập tên nguồn thu' }]}>
              <Input placeholder="Ví dụ: Nguồn thu Kishop" maxLength={160} />
            </Form.Item>
            <Form.Item name="orgUnitId" label="Thuộc đơn vị">
              <DepartmentSelect
                valueKey="id"
                placeholder="Chọn đơn vị trực thuộc"
                onSelectDepartment={(unit) => setSelectedOrgUnitName(unit?.name || '')}
                onCreated={(unit) => setSelectedOrgUnitName(unit?.name || '')}
              />
            </Form.Item>
            <Form.Item name="channelType" label="Kênh bán" rules={[{ required: true }]}>
              <Select
                options={[
                  { value: 'web', label: 'Website / Thương mại điện tử' },
                  { value: 'marketplace', label: 'Sàn TMĐT' },
                  { value: 'pos', label: 'Điểm bán lẻ POS' },
                  { value: 'b2b', label: 'Bán buôn B2B' },
                  { value: 'other', label: 'Nguồn thu khác' },
                ]}
              />
            </Form.Item>
            <Form.Item name="platform" label="Nền tảng / Cổng">
              <Input placeholder="Web, Shopee, Game..." maxLength={80} />
            </Form.Item>
            <Form.Item name="defaultItemName" label="Tên hàng hóa, dịch vụ" rules={[{ required: true, message: 'Nhập tên hàng hóa, dịch vụ' }]} style={{ gridColumn: '1 / -1' }}>
              <Input placeholder="Ví dụ: Dịch vụ cho thuê máy chủ đám mây (Cloud Server)" maxLength={240} />
            </Form.Item>
            <Form.Item name="defaultItemCode" label="Mã hàng hóa">
              <Input placeholder="Ví dụ: DV1" maxLength={40} />
            </Form.Item>
            <Form.Item name="defaultUnit" label="Đơn vị tính">
              <Input placeholder="Lần" maxLength={40} />
            </Form.Item>
            <Form.Item name="defaultVatRate" label="Thuế suất GTGT">
              <Select
                options={[
                  { value: '10', label: '10%' },
                  { value: '8', label: '8% (Giảm thuế GTGT)' },
                  { value: '5', label: '5%' },
                  { value: '0', label: '0%' },
                  { value: '-2', label: 'Không chịu thuế GTGT' },
                  { value: '-1', label: 'Không kê khai tính nộp' },
                ]}
              />
            </Form.Item>
            <Form.Item name="defaultRevenueAccount" label="Tài khoản doanh thu mặc định">
              <Input placeholder="511" maxLength={20} />
            </Form.Item>
            <div style={{ gridColumn: '1 / -1', fontSize: 13, color: '#0F766E' }}>
              Cấu trúc mã thanh toán (tự động đồng bộ sao kê ngân hàng)
            </div>
            <Form.Item name="paymentCodePrefix" label="Tiền tố" extra="2-5 ký tự chữ cái">
              <Input
                placeholder="DH"
                maxLength={10}
                onChange={(e) => {
                  const up = e.target.value.toUpperCase().replace(/[^A-Z]/g, '');
                  setQuickPayPrefix(up);
                  createForm.setFieldsValue({ paymentCodePrefix: up });
                }}
              />
            </Form.Item>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6, alignItems: 'start' }}>
              <Form.Item name="paymentCodeSuffixFrom" label="Hậu tố Từ">
                <Select options={[3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({ value: n, label: `Từ ${n} ký tự` }))} />
              </Form.Item>
              <Form.Item name="paymentCodeSuffixTo" label="Đến">
                <Select
                  onChange={(v: number) => setQuickPayTo(Number(v) || 10)}
                  options={[3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({ value: n, label: `Đến ${n} ký tự` }))}
                />
              </Form.Item>
              <Form.Item name="paymentCodeSuffixType" label="Là">
                <Select
                  onChange={(v: any) => setQuickPayType((v || 'digits') as 'digits' | 'alphanumeric' | 'letters')}
                  options={[
                    { value: 'digits', label: 'Số nguyên' },
                    { value: 'alphanumeric', label: 'Chữ và số' },
                    { value: 'letters', label: 'Chữ cái' },
                  ]}
                />
              </Form.Item>
            </div>
            <div style={{ gridColumn: '1 / -1', fontSize: 12.5, color: '#64748B' }}>
              {`Ví dụ: ${(quickPayPrefix || 'DH')}${quickPayType === 'letters' ? 'A'.repeat(quickPayTo) : quickPayType === 'alphanumeric' ? '1A'.repeat(Math.ceil(quickPayTo / 2)).slice(0, quickPayTo) : '1'.repeat(quickPayTo)}`}
            </div>
          </div>
        </Form>
      </Modal>
    </>
  );
};
