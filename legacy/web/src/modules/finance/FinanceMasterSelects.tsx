import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppstoreOutlined, PlusOutlined } from '@ant-design/icons';
import { Alert, Button, Form, Input, InputNumber, Modal, Select, message } from '../../custom-ui';
import {
  chartOfAccountsApi,
  collectionsApi,
  CrmContact,
  CrmContactType,
  financeBankAccountsApi,
  FinanceBankAccount,
  shopSourcesApi,
  type ShopSourceProductRecord,
  type ShopSourceRecord,
} from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { dataService, generateEntityUuid, resolveCanonicalEntityId } from '../../services/dataService';
import { createSystemCode } from '../../utils/systemCode';
import { ContactSelect } from '../crm/ContactSelect';

const safeTrim = (v: unknown) => String(v ?? '').trim();

export function formatShopSourceLabel(shopCode?: string | null, shopName?: string | null): string {
  const code = safeTrim(shopCode);
  const name = safeTrim(shopName);
  if (code && name) {
    return /^SYS-/i.test(code) ? name : `${code} - ${name}`;
  }
  return name || code;
}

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
        legalEntity: safeTrim(vals.legalEntity) || '',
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
  const [verified, setVerified] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setVerified(false);
    setLoading(true);
    try {
      const rows = await dataService.refreshGenericData('business_org_units');
      if (Array.isArray(rows)) setUnits(rows as OrgUnitRecord[]);
      setVerified(Array.isArray(rows));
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
        autoSelectOnly={verified && !loading && !onSelectDepartment && units.every(u => !u.status || u.status === 'Đang hoạt động')}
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
  const [verified, setVerified] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setVerified(false);
    setLoading(true);
    try {
      const rows = await dataService.refreshGenericData('dropdown_positions');
      if (Array.isArray(rows)) setPositions(rows as PositionRecord[]);
      setVerified(Array.isArray(rows));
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
        autoSelectOnly={verified && !loading}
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
  accountPrefix?: string;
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
  accountPrefix,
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
      .filter((a) => !accountPrefix || a.code.startsWith(accountPrefix))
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
  }, [accounts, accountPrefix, leafOnly, parentCodes, selectedValues]);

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
  const [verified, setVerified] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setVerified(false);
    setLoading(true);
    try {
      const rows = await dataService.refreshGenericData('finance_costing');
      if (Array.isArray(rows)) setProjects(rows as CostingProjectRecord[]);
      setVerified(Array.isArray(rows));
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
        autoSelectOnly={verified && !loading && !onSelectProject && projects.every(p => p.status === 'Đang thực hiện')}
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

const DEFAULT_CONSUMER_BUYER = 'Bán cho người tiêu dùng';

const SHOP_CHANNEL_LABELS: Record<string, string> = {
  web: 'Website / TMĐT',
  marketplace: 'Sàn TMĐT',
  pos: 'Điểm bán POS',
  b2b: 'Bán buôn B2B',
  other: 'Nguồn thu khác',
};

const SHOP_TEMPLATE_TOKENS = [
  { token: '{{buyer_name}}', label: 'Tên khách hàng API' },
  { token: '{{buyer_tax_code}}', label: 'MST khách API' },
  { token: '{{buyer_address}}', label: 'Địa chỉ API' },
  { token: '{{buyer_email}}', label: 'Email API' },
  { token: '{{product_name}}', label: 'Tên sản phẩm API' },
  { token: '{{product_code}}', label: 'Mã sản phẩm API' },
  { token: '{{order_code}}', label: 'Mã đơn hàng API' },
];

const SHOP_INTERMEDIARY_RE = /\b(vi\s*momo|momo|dich\s+vu\s+di\s+dong\s+truc\s+tuyen|shopeepay|shopee\s*pay|airpay|zalopay|zalo\s*pay|zion|vnpay|vnpt\s*pay|viettel\s*pay|viettel\s*money|payoo|baokim|nganluong|onepay|9pay|appotapay|alepay|pay2s|sepay|napas|thesieure|gachthe)\b/i;

const SHOP_VAT_OPTIONS = [
  { value: '10', label: '10%' },
  { value: '8', label: '8% (Giảm thuế GTGT)' },
  { value: '5', label: '5%' },
  { value: '0', label: '0%' },
  { value: '-2', label: 'Không chịu thuế GTGT' },
  { value: '-1', label: 'Không kê khai tính nộp' },
];

export interface ShopSourceFormModalProps {
  open: boolean;
  editing?: ShopSourceRecord | null;
  companyId?: string;
  initialValues?: Partial<ShopSourceRecord>;
  submitLabel?: string;
  onCancel: () => void;
  onSaved?: (shop: ShopSourceRecord, syncStats?: { matchedBankCount?: number }) => void;
  onManageProducts?: (shop: ShopSourceRecord) => void;
}

/** Dialog gốc dùng chung cho thêm mới / cập nhật Nguồn thu (dùng chung tại ShopSourcesPanel, nút + của ShopSourceSelect và Cảnh báo). */
export const ShopSourceFormModal: React.FC<ShopSourceFormModalProps> = ({
  open,
  editing = null,
  companyId = '',
  initialValues,
  submitLabel,
  onCancel,
  onSaved,
  onManageProducts,
}) => {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [selectedOrgUnitName, setSelectedOrgUnitName] = useState('');
  const [watchedBuyerName, setWatchedBuyerName] = useState(DEFAULT_CONSUMER_BUYER);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    if (editing) {
      const buyerName = editing.defaultBuyerName || DEFAULT_CONSUMER_BUYER;
      setSelectedOrgUnitName(editing.orgUnitName || '');
      setWatchedBuyerName(buyerName);
      form.setFieldsValue({
        code: editing.code,
        name: editing.name,
        orgUnitId: editing.orgUnitId || undefined,
        channelType: editing.channelType || 'web',
        platform: editing.platform || '',
        defaultRevenueAccount: editing.defaultRevenueAccount || '511',
        defaultReceivableAccount: editing.defaultReceivableAccount || '131',
        defaultItemName: editing.defaultItemName || '',
        defaultItemCode: editing.defaultItemCode || '',
        defaultUnit: editing.defaultUnit || 'Lần',
        defaultVatRate: editing.defaultVatRate !== undefined && editing.defaultVatRate !== null ? String(editing.defaultVatRate) : '10',
        defaultBuyerName: buyerName,
        defaultBuyerTaxCode: editing.defaultBuyerTaxCode || '',
        defaultBuyerAddress: editing.defaultBuyerAddress || '',
        defaultBuyerEmail: editing.defaultBuyerEmail || '',
        buyerNameTemplate: editing.buyerNameTemplate || '',
        itemNameTemplate: editing.itemNameTemplate || '',
        status: editing.status || 'active',
        notes: editing.notes || '',
      });
    } else {
      const buyerName = initialValues?.defaultBuyerName || DEFAULT_CONSUMER_BUYER;
      setSelectedOrgUnitName(initialValues?.orgUnitName || '');
      setWatchedBuyerName(buyerName);
      form.setFieldsValue({
        code: initialValues?.code || '',
        name: initialValues?.name || '',
        orgUnitId: initialValues?.orgUnitId || undefined,
        channelType: initialValues?.channelType || 'web',
        platform: initialValues?.platform || '',
        defaultRevenueAccount: initialValues?.defaultRevenueAccount || '511',
        defaultReceivableAccount: initialValues?.defaultReceivableAccount || '131',
        defaultItemName: initialValues?.defaultItemName || '',
        defaultItemCode: initialValues?.defaultItemCode || '',
        defaultUnit: initialValues?.defaultUnit || 'Lần',
        defaultVatRate: initialValues?.defaultVatRate !== undefined && initialValues?.defaultVatRate !== null ? String(initialValues.defaultVatRate) : '10',
        defaultBuyerName: buyerName,
        defaultBuyerTaxCode: initialValues?.defaultBuyerTaxCode || '',
        defaultBuyerAddress: initialValues?.defaultBuyerAddress || '',
        defaultBuyerEmail: initialValues?.defaultBuyerEmail || '',
        buyerNameTemplate: initialValues?.buyerNameTemplate ?? '{{buyer_name}}',
        itemNameTemplate: initialValues?.itemNameTemplate ?? '{{product_name}}',
        status: initialValues?.status || 'active',
        notes: initialValues?.notes || '',
      });
    }
  }, [open, editing, initialValues, form]);

  const buyerIsIntermediary = SHOP_INTERMEDIARY_RE.test(normalizeSearchText(watchedBuyerName));
  const buyerIsCustom = Boolean(
    watchedBuyerName.trim()
    && !/\{\{.*\}\}/.test(watchedBuyerName)
    && normalizeSearchText(watchedBuyerName) !== normalizeSearchText(DEFAULT_CONSUMER_BUYER),
  );

  const handleSave = async (vals: any) => {
    const cleanBuyer = safeTrim(vals.defaultBuyerName) || DEFAULT_CONSUMER_BUYER;
    if (SHOP_INTERMEDIARY_RE.test(normalizeSearchText(cleanBuyer))) {
      message.error('Không dùng tên ví điện tử hoặc đơn vị trung gian thanh toán làm người mua. Hãy dùng "Bán cho người tiêu dùng".');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        companyId: companyId || editing?.companyId || '',
        code: safeTrim(vals.code).toUpperCase(),
        name: safeTrim(vals.name),
        orgUnitId: safeTrim(vals.orgUnitId),
        orgUnitName: safeTrim(selectedOrgUnitName),
        channelType: vals.channelType || 'web',
        platform: safeTrim(vals.platform),
        defaultRevenueAccount: safeTrim(vals.defaultRevenueAccount) || '511',
        defaultReceivableAccount: safeTrim(vals.defaultReceivableAccount) || '131',
        defaultItemName: safeTrim(vals.defaultItemName),
        defaultItemCode: safeTrim(vals.defaultItemCode),
        defaultUnit: safeTrim(vals.defaultUnit) || 'Lần',
        defaultVatRate: vals.defaultVatRate !== undefined && vals.defaultVatRate !== '' ? Number(vals.defaultVatRate) : 10,
        defaultBuyerName: cleanBuyer,
        defaultBuyerTaxCode: safeTrim(vals.defaultBuyerTaxCode),
        defaultBuyerAddress: safeTrim(vals.defaultBuyerAddress),
        defaultBuyerEmail: safeTrim(vals.defaultBuyerEmail),
        buyerNameTemplate: safeTrim(vals.buyerNameTemplate),
        itemNameTemplate: safeTrim(vals.itemNameTemplate),
        status: vals.status === 'inactive' ? 'inactive' : 'active',
        notes: safeTrim(vals.notes),
      } as Partial<ShopSourceRecord>;
      const res = editing
        ? await shopSourcesApi.update(editing.id, payload)
        : await shopSourcesApi.create(payload);
      const savedShop = res.data.shop;
      const syncStats = (res.data as any)?.syncStats;
      const synced = Number(syncStats?.matchedBankCount || 0);
      message.success(
        `${editing ? 'Đã cập nhật' : 'Đã tạo'} nguồn thu ${savedShop.code}${synced > 0 ? ` và tự động khớp ${synced} giao dịch ngân hàng` : ''}.`,
      );
      onSaved?.(savedShop, syncStats);
      onCancel();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu nguồn thu.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={editing ? `Cập nhật nguồn thu: ${editing.code}` : 'Thêm Nguồn thu'}
      width={760}
      onCancel={() => !saving && onCancel()}
      maskClosable={!saving}
      destroyOnClose
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
          <div>
            {editing && onManageProducts && (
              <Button
                htmlType="button"
                icon={<AppstoreOutlined />}
                onClick={() => onManageProducts(editing)}
              >
                Quản lý danh sách Sản phẩm ({editing.productCount || 0})
              </Button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button htmlType="button" disabled={saving} onClick={onCancel}>Hủy</Button>
            <Button
              type="primary"
              htmlType="button"
              loading={saving}
              disabled={buyerIsIntermediary}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void form.submit()}
            >
              {submitLabel || 'Lưu'}
            </Button>
          </div>
        </div>
      }
    >
      <div onSubmit={(e) => e.stopPropagation()}>
        <Form form={form} layout="vertical" onFinish={handleSave}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="code" label="Mã nguồn thu" rules={[{ required: true, message: 'Nhập mã nguồn thu' }]}>
              <Input placeholder="Ví dụ: WEBCHINH" maxLength={40} />
            </Form.Item>
            <Form.Item name="name" label="Tên hiển thị" rules={[{ required: true, message: 'Nhập tên nguồn thu' }]}>
              <Input placeholder="Ví dụ: Website bán hàng chính" maxLength={160} />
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
                options={Object.entries(SHOP_CHANNEL_LABELS).map(([k, label]) => ({ value: k, label }))}
              />
            </Form.Item>
            <Form.Item name="platform" label="Nền tảng / Sàn">
              <Input placeholder="Web, Shopee, POS..." maxLength={80} />
            </Form.Item>
            <Form.Item name="status" label="Trạng thái">
              <Select
                options={[
                  { value: 'active', label: 'Đang hoạt động' },
                  { value: 'inactive', label: 'Ngưng hoạt động' },
                ]}
              />
            </Form.Item>

            <div style={{ gridColumn: '1 / -1', fontSize: 13.5, color: '#0F766E', paddingTop: 4 }}>
              Cấu hình Người mua và biến mẫu API web ngoài
            </div>

            {buyerIsIntermediary && (
              <div style={{ gridColumn: '1 / -1' }}>
                <Alert
                  type="error"
                  showIcon
                  message={`Không dùng tên ví thanh toán làm người mua (nên để "${DEFAULT_CONSUMER_BUYER}")`}
                />
              </div>
            )}

            {!buyerIsIntermediary && buyerIsCustom && (
              <div style={{ gridColumn: '1 / -1' }}>
                <Alert
                  type="warning"
                  showIcon
                  message={`Tên người mua khác mặc định "${DEFAULT_CONSUMER_BUYER}"`}
                />
              </div>
            )}

            <Form.Item name="defaultBuyerName" label="Tên người mua mặc định" rules={[{ required: true, message: 'Nhập tên người mua mặc định' }]}>
              <Input
                placeholder={DEFAULT_CONSUMER_BUYER}
                maxLength={200}
                onChange={(e) => setWatchedBuyerName(e.target.value)}
              />
            </Form.Item>
            <Form.Item name="buyerNameTemplate" label="Mẫu tên người mua từ API web ngoài">
              <Input placeholder="{{buyer_name}}" maxLength={200} />
            </Form.Item>
            <Form.Item name="defaultBuyerTaxCode" label="Mã số thuế người mua mặc định">
              <Input placeholder="Để trống hoặc {{buyer_tax_code}}" maxLength={40} />
            </Form.Item>
            <Form.Item name="defaultBuyerEmail" label="Email nhận hóa đơn mặc định">
              <Input placeholder="Để trống hoặc {{buyer_email}}" maxLength={160} />
            </Form.Item>
            <Form.Item name="defaultBuyerAddress" label="Địa chỉ người mua mặc định" style={{ gridColumn: '1 / -1' }}>
              <Input placeholder="Để trống hoặc {{buyer_address}}" maxLength={300} />
            </Form.Item>

            <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 12.5, color: '#64748B' }}>Biến mẫu API web ngoài:</span>
              {SHOP_TEMPLATE_TOKENS.map((t) => (
                <button
                  key={t.token}
                  type="button"
                  title={`Bấm để chèn ${t.token} (${t.label})`}
                  onClick={() => {
                    const targetField = t.token.includes('product') ? 'itemNameTemplate' : 'buyerNameTemplate';
                    const cur = String(form.getFieldValue(targetField) || '').trim();
                    form.setFieldsValue({ [targetField]: cur ? `${cur} ${t.token}` : t.token });
                  }}
                  style={{
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    color: '#0F766E',
                    borderRadius: 6,
                    padding: '4px 10px',
                    fontSize: 13,
                    cursor: 'pointer',
                    height: 32,
                    boxSizing: 'border-box',
                  }}
                >
                  {t.token}
                </button>
              ))}
            </div>

            <div style={{ gridColumn: '1 / -1', fontSize: 13.5, color: '#0F766E', paddingTop: 4 }}>
              Sản phẩm khởi tạo nhanh (tùy chọn, thêm nhiều sản phẩm kèm ảnh trong mục Sản phẩm)
            </div>

            <Form.Item name="defaultItemName" label="Tên sản phẩm hoặc dịch vụ khởi tạo">
              <Input placeholder="Để trống nếu quản lý sản phẩm riêng trong mục Sản phẩm" maxLength={240} />
            </Form.Item>
            <Form.Item name="itemNameTemplate" label="Mẫu tên sản phẩm từ API web ngoài">
              <Input placeholder="{{product_name}}" maxLength={240} />
            </Form.Item>
            <Form.Item name="defaultItemCode" label="Mã hàng hóa">
              <Input placeholder="Ví dụ: SP01" maxLength={40} />
            </Form.Item>
            <Form.Item name="defaultUnit" label="Đơn vị tính">
              <Input placeholder="Lần" maxLength={40} />
            </Form.Item>
            <Form.Item name="defaultVatRate" label="Thuế suất GTGT">
              <Select options={SHOP_VAT_OPTIONS} />
            </Form.Item>
            <Form.Item name="defaultRevenueAccount" label="Tài khoản doanh thu mặc định">
              <Input placeholder="511" maxLength={20} />
            </Form.Item>
            <Form.Item name="defaultReceivableAccount" label="Tài khoản công nợ mặc định">
              <Input placeholder="131" maxLength={20} />
            </Form.Item>
            <Form.Item name="notes" label="Ghi chú">
              <Input placeholder="Ghi chú vận hành" maxLength={300} />
            </Form.Item>
          </div>
        </Form>
      </div>
    </Modal>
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
  placeholder = 'Chọn nguồn thu',
  allowClear = true,
  disabled = false,
  style,
}) => {
  const { user } = useAuth();
  const canCreate = user?.role === 'ADMIN' || Boolean(user?.delegatedPermissions?.finance?.create);
  const [shops, setShops] = useState<ShopSourceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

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
            style={SQUARE_PLUS_STYLE}
            onClick={(e: React.MouseEvent) => {
              e.preventDefault();
              e.stopPropagation();
              setCreateOpen(true);
            }}
          />
        )}
      </div>
      {canCreate && (
        <ShopSourceFormModal
          open={createOpen}
          companyId={companyId}
          submitLabel="Lưu và chọn"
          onCancel={() => setCreateOpen(false)}
          onSaved={(created) => {
            invalidateAllShopProductsCache();
            setShops((prev) => [...prev.filter((s) => s.id !== created.id), created]);
            onChange?.(created.id, created);
          }}
        />
      )}
    </>
  );
};

// Lightweight shared cache + in-flight deduplication so rendering ShopProductSelect / UnifiedShopProductSelect across many table rows makes only 1 HTTP call.
const shopProductsCache = new Map<string, { ts: number; items: ShopSourceProductRecord[] }>();
const shopProductsInflight = new Map<string, Promise<ShopSourceProductRecord[]>>();
const SHOP_PRODUCTS_TTL_MS = 15000;

let allShopCatalogCache: { ts: number; shops: ShopSourceRecord[]; products: ShopSourceProductRecord[] } | null = null;
let allShopCatalogInflight: Promise<{ shops: ShopSourceRecord[]; products: ShopSourceProductRecord[] }> | null = null;

export function invalidateAllShopProductsCache(): void {
  allShopCatalogCache = null;
  allShopCatalogInflight = null;
  shopProductsCache.clear();
  shopProductsInflight.clear();
}

export function invalidateShopProductsCache(shopId?: string): void {
  allShopCatalogCache = null;
  allShopCatalogInflight = null;
  if (shopId) {
    shopProductsCache.delete(shopId);
    shopProductsInflight.delete(shopId);
  } else {
    shopProductsCache.clear();
    shopProductsInflight.clear();
  }
}

async function fetchAllShopCatalogCached(force = false): Promise<{ shops: ShopSourceRecord[]; products: ShopSourceProductRecord[] }> {
  const now = Date.now();
  if (!force && allShopCatalogCache && now - allShopCatalogCache.ts < SHOP_PRODUCTS_TTL_MS) {
    return { shops: allShopCatalogCache.shops, products: allShopCatalogCache.products };
  }
  if (!force && allShopCatalogInflight) return allShopCatalogInflight;
  const req = Promise.all([
    shopSourcesApi.list({ status: 'active' }).catch(() => ({ data: { shops: [] } })),
    shopSourcesApi.listAllProducts().catch(() => ({ data: { products: [] } })),
  ])
    .then(([shopsRes, prodsRes]) => {
      const shops = (Array.isArray(shopsRes.data?.shops) ? shopsRes.data.shops : []).filter((s) => s.status !== 'inactive');
      const activeShopIds = new Set(shops.map((s) => s.id));
      const products = (Array.isArray(prodsRes.data?.products) ? prodsRes.data.products : []).filter(
        (p) => p.status !== 'inactive' && activeShopIds.has(p.shopId),
      );
      allShopCatalogCache = { ts: Date.now(), shops, products };
      allShopCatalogInflight = null;
      return { shops, products };
    })
    .catch(() => {
      allShopCatalogInflight = null;
      return allShopCatalogCache ? { shops: allShopCatalogCache.shops, products: allShopCatalogCache.products } : { shops: [], products: [] };
    });
  allShopCatalogInflight = req;
  return req;
}

async function fetchShopProductsCached(shopId: string, force = false): Promise<ShopSourceProductRecord[]> {
  const sid = safeTrim(shopId);
  if (!sid) return [];
  const now = Date.now();
  const cached = shopProductsCache.get(sid);
  if (!force && cached && now - cached.ts < SHOP_PRODUCTS_TTL_MS) {
    return cached.items;
  }
  const existing = !force ? shopProductsInflight.get(sid) : undefined;
  if (existing) return existing;
  const req = shopSourcesApi.listProducts(sid)
    .then((res) => {
      const active = (Array.isArray(res.data?.products) ? res.data.products : []).filter((p) => p.status !== 'inactive');
      shopProductsCache.set(sid, { ts: Date.now(), items: active });
      shopProductsInflight.delete(sid);
      return active;
    })
    .catch(() => {
      shopProductsInflight.delete(sid);
      return cached?.items || [];
    });
  shopProductsInflight.set(sid, req);
  return req;
}

export const VN_LEGAL_PRODUCT_ITEM_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'goods', label: 'Hàng hóa bán ra (TK 5111)' },
  { value: 'service', label: 'Dịch vụ cung cấp (TK 5113)' },
  { value: 'transaction_fee', label: 'Phí giao dịch thanh toán (TK 642 / 1388)' },
  { value: 'platform_fee', label: 'Phí sàn thương mại điện tử (TK 641 / 1388)' },
  { value: 'bank_fee', label: 'Phí dịch vụ ngân hàng (TK 6425)' },
  { value: 'shipping_fee', label: 'Phí vận chuyển và giao nhận (TK 641 / 5113)' },
  { value: 'payment_discount', label: 'Chiết khấu thanh toán và khuyến mại (TK 635 / 521)' },
  { value: 'intermediary_clearing', label: 'Thu hộ và đối soát trung gian (TK 1388 / 3388)' },
];

export const VN_SETTLEMENT_FEE_ITEM_TYPES = [
  'transaction_fee',
  'platform_fee',
  'bank_fee',
  'shipping_fee',
  'payment_discount',
  'intermediary_clearing',
  'service',
];

export interface ShopProductSelectProps {
  shopId?: string;
  value?: string;
  onChange?: (productId: string, product?: ShopSourceProductRecord) => void;
  placeholder?: string;
  allowClear?: boolean;
  disabled?: boolean;
  allowedItemTypes?: string[];
  defaultItemType?: string;
  style?: React.CSSProperties;
}

/** Chọn sản phẩm thuộc Nguồn thu (hoạt động cả khi sản phẩm không có mã thanh toán tự động), kèm nút + thêm nhanh sản phẩm chuẩn luật VN. */
export const ShopProductSelect: React.FC<ShopProductSelectProps> = ({
  shopId = '',
  value,
  onChange,
  placeholder = 'Chọn sản phẩm',
  allowClear = true,
  disabled = false,
  allowedItemTypes,
  defaultItemType,
  style,
}) => {
  const { user } = useAuth();
  const canCreate = user?.role === 'ADMIN' || Boolean(user?.delegatedPermissions?.finance?.create);
  const cleanShopId = safeTrim(shopId);
  const itemTypeOptions = useMemo(() => {
    if (!allowedItemTypes || allowedItemTypes.length === 0) return VN_LEGAL_PRODUCT_ITEM_TYPE_OPTIONS;
    const allowSet = new Set(allowedItemTypes);
    const filtered = VN_LEGAL_PRODUCT_ITEM_TYPE_OPTIONS.filter((o) => allowSet.has(o.value));
    return filtered.length > 0 ? filtered : VN_LEGAL_PRODUCT_ITEM_TYPE_OPTIONS;
  }, [allowedItemTypes]);
  const [products, setProducts] = useState<ShopSourceProductRecord[]>(() =>
    cleanShopId ? (shopProductsCache.get(cleanShopId)?.items || []) : [],
  );
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  useEffect(() => {
    if (!cleanShopId) {
      setProducts([]);
      return;
    }
    let active = true;
    const cached = shopProductsCache.get(cleanShopId);
    if (cached) setProducts(cached.items);
    setLoading(!cached);
    void fetchShopProductsCached(cleanShopId).then((items) => {
      if (active) {
        setProducts(items);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [cleanShopId]);

  const options = useMemo(() => {
    const base = products.map((p) => {
      const priceTxt = Number(p.unitPrice || 0) > 0 ? ` - ${Math.round(Number(p.unitPrice)).toLocaleString('vi-VN')} đ` : '';
      const prefixTxt = p.paymentCodePrefix ? ` [${p.paymentCodePrefix}]` : '';
      return {
        value: p.id,
        label: `${p.code ? `${p.code} - ` : ''}${p.name}${priceTxt}${prefixTxt}`,
      };
    });
    if (value && !base.some((o) => o.value === value)) {
      base.unshift({ value, label: value });
    }
    return base;
  }, [products, value]);

  const handleQuickCreate = async (vals: any) => {
    if (!cleanShopId) {
      message.warning('Hãy chọn Nguồn thu trước khi thêm sản phẩm.');
      return;
    }
    setSaving(true);
    try {
      const res = await shopSourcesApi.createProduct(cleanShopId, {
        code: safeTrim(vals.code).toUpperCase() || `SP-${String(products.length + 1).padStart(2, '0')}`,
        name: safeTrim(vals.name),
        itemType: safeTrim(vals.itemType) || defaultItemType || itemTypeOptions[0]?.value || 'goods',
        unit: safeTrim(vals.unit) || 'Lần',
        unitPrice: Math.max(0, Math.round(Number(vals.unitPrice || 0))),
        vatRate: vals.vatRate !== undefined && vals.vatRate !== '' ? Number(vals.vatRate) : 10,
        paymentCodePrefix: safeTrim(vals.paymentCodePrefix).toUpperCase().replace(/[^A-Z]/g, ''),
        status: 'active',
        description: safeTrim(vals.description),
      });
      const created = res.data.product;
      invalidateShopProductsCache(cleanShopId);
      const refreshed = await fetchShopProductsCached(cleanShopId, true);
      setProducts(refreshed);
      onChange?.(created.id, created);
      form.resetFields();
      setCreateOpen(false);
      message.success(`Đã thêm ${created.name} và chọn tự động.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể thêm sản phẩm mới.');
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
          disabled={disabled || !cleanShopId}
          loading={loading}
          placeholder={cleanShopId ? placeholder : 'Chọn Nguồn thu trước'}
          value={value || undefined}
          style={{ flex: 1, minWidth: 0 }}
          filterOption={matchOptionSearch}
          onChange={(nextVal: string) => {
            const clean = safeTrim(nextVal);
            const matched = products.find((p) => p.id === clean);
            onChange?.(clean, matched);
          }}
          options={options}
        />
        {canCreate && !disabled && cleanShopId && (
          <Button
            className="ant-btn-square-icon"
            htmlType="button"
            aria-label="Thêm sản phẩm cho nguồn thu"
            title="Thêm sản phẩm cho nguồn thu"
            icon={<PlusOutlined />}
            style={SQUARE_PLUS_STYLE}
            onClick={(e: React.MouseEvent) => {
              e.preventDefault();
              e.stopPropagation();
              form.resetFields();
              form.setFieldsValue({
                code: `SP-${String(products.length + 1).padStart(2, '0')}`,
                itemType: defaultItemType || itemTypeOptions[0]?.value || 'goods',
                unit: 'Lần',
                unitPrice: 0,
                vatRate: '10',
                paymentCodePrefix: '',
              });
              setCreateOpen(true);
            }}
          />
        )}
      </div>
      {canCreate && (
        <Modal
          open={createOpen}
          title="Thêm sản phẩm / dịch vụ cho Nguồn thu"
          width={640}
          onCancel={() => !saving && setCreateOpen(false)}
          maskClosable={!saving}
          destroyOnClose
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button htmlType="button" disabled={saving} onClick={() => setCreateOpen(false)}>Hủy</Button>
              <Button
                type="primary"
                htmlType="button"
                loading={saving}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => void form.submit()}
              >
                Lưu và chọn
              </Button>
            </div>
          }
        >
          <div onSubmit={(e) => e.stopPropagation()}>
            <Form form={form} layout="vertical" onFinish={handleQuickCreate}>
              <Form.Item name="itemType" label="Phân loại theo quy định kế toán VN" rules={[{ required: true, message: 'Chọn phân loại hợp lệ' }]}>
                <Select options={itemTypeOptions} />
              </Form.Item>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 14 }}>
                <Form.Item name="code" label="Mã sản phẩm" rules={[{ required: true, message: 'Nhập mã sản phẩm' }]}>
                  <Input placeholder="Ví dụ: SP-01 hoặc PHI-GD" maxLength={40} />
                </Form.Item>
                <Form.Item name="name" label="Tên sản phẩm, dịch vụ hoặc phí" rules={[{ required: true, message: 'Nhập tên sản phẩm' }]}>
                  <Input placeholder="Ví dụ: Phí giao dịch thanh toán, Gói dịch vụ..." maxLength={240} />
                </Form.Item>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14 }}>
                <Form.Item name="unit" label="Đơn vị tính">
                  <Input placeholder="Lần, Gói, Tháng" maxLength={40} />
                </Form.Item>
                <Form.Item name="unitPrice" label="Đơn giá (VND)">
                  <InputNumber min={0} style={{ width: '100%' }} placeholder="0" />
                </Form.Item>
                <Form.Item name="vatRate" label="Thuế suất GTGT">
                  <Select options={SHOP_VAT_OPTIONS} />
                </Form.Item>
              </div>
              <Form.Item name="paymentCodePrefix" label="Tiền tố mã thanh toán (tùy chọn)">
                <Input placeholder="2-12 ký tự chữ cái (VD: DH, DONHANG) hoặc để trống" maxLength={12} />
              </Form.Item>
              <Form.Item name="description" label="Mô tả thêm">
                <Input placeholder="Mô tả ngắn gọn hàng hóa, dịch vụ hoặc loại phí" maxLength={300} />
              </Form.Item>
            </Form>
          </div>
        </Modal>
      )}
    </>
  );
};

export interface UnifiedShopProductSelectProps {
  shopId?: string;
  productId?: string;
  onChange?: (
    productId: string,
    shopId: string,
    product?: ShopSourceProductRecord,
    shop?: ShopSourceRecord,
  ) => void;
  companyId?: string;
  placeholder?: string;
  allowClear?: boolean;
  disabled?: boolean;
  allowedItemTypes?: string[];
  defaultItemType?: string;
  style?: React.CSSProperties;
}

const SHOP_FALLBACK_PREFIX = '__shop__:';

/** Một menu thả duy nhất chọn sản phẩm của mọi Nguồn thu, kèm nút + mở hộp thoại chọn Nguồn thu để thêm sản phẩm mới. */
export const UnifiedShopProductSelect: React.FC<UnifiedShopProductSelectProps> = ({
  shopId = '',
  productId = '',
  onChange,
  companyId = '',
  placeholder = 'Chọn sản phẩm',
  allowClear = true,
  disabled = false,
  allowedItemTypes,
  defaultItemType,
  style,
}) => {
  const { user } = useAuth();
  const canCreate = user?.role === 'ADMIN' || Boolean(user?.delegatedPermissions?.finance?.create);
  const itemTypeOptions = useMemo(() => {
    if (!allowedItemTypes || allowedItemTypes.length === 0) return VN_LEGAL_PRODUCT_ITEM_TYPE_OPTIONS;
    const allowSet = new Set(allowedItemTypes);
    const filtered = VN_LEGAL_PRODUCT_ITEM_TYPE_OPTIONS.filter((o) => allowSet.has(o.value));
    return filtered.length > 0 ? filtered : VN_LEGAL_PRODUCT_ITEM_TYPE_OPTIONS;
  }, [allowedItemTypes]);

  const [shops, setShops] = useState<ShopSourceRecord[]>(() => allShopCatalogCache?.shops || []);
  const [products, setProducts] = useState<ShopSourceProductRecord[]>(() => allShopCatalogCache?.products || []);
  const [loading, setLoading] = useState(() => !allShopCatalogCache);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modalShopId, setModalShopId] = useState('');
  const [form] = Form.useForm();

  useEffect(() => {
    let active = true;
    const cached = allShopCatalogCache;
    if (cached) {
      setShops(cached.shops);
      setProducts(cached.products);
      setLoading(false);
    } else {
      setLoading(true);
    }
    void fetchAllShopCatalogCached().then((res) => {
      if (!active) return;
      setShops(res.shops);
      setProducts(res.products);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const filteredShops = useMemo(() => {
    const cleanCompany = safeTrim(companyId);
    return cleanCompany ? shops.filter((s) => !s.companyId || s.companyId === cleanCompany) : shops;
  }, [shops, companyId]);

  const shopById = useMemo(() => new Map(filteredShops.map((s) => [s.id, s])), [filteredShops]);

  const filteredProducts = useMemo(() => {
    const allowSet = allowedItemTypes && allowedItemTypes.length > 0 ? new Set(allowedItemTypes) : null;
    return products.filter((p) => {
      if (!shopById.has(p.shopId)) return false;
      if (allowSet && p.itemType && !allowSet.has(p.itemType)) return false;
      return true;
    });
  }, [products, shopById, allowedItemTypes]);

  const effectiveValue = useMemo(() => {
    const cleanPid = safeTrim(productId);
    const cleanSid = safeTrim(shopId);
    if (cleanPid && filteredProducts.some((p) => p.id === cleanPid)) return cleanPid;
    if (cleanSid) {
      const shopProds = filteredProducts.filter((p) => p.shopId === cleanSid);
      if (shopProds.length > 0) return shopProds[0].id;
      if (shopById.has(cleanSid)) return `${SHOP_FALLBACK_PREFIX}${cleanSid}`;
    }
    return undefined;
  }, [productId, shopId, filteredProducts, shopById]);

  const options = useMemo(() => {
    const shopHasProd = new Set<string>();
    const list: Array<{ value: string; label: string }> = [];
    for (const p of filteredProducts) {
      shopHasProd.add(p.shopId);
      const shop = shopById.get(p.shopId);
      const shopSuffix = shop ? ` (${shop.name})` : '';
      const prefixTag = p.paymentCodePrefix ? ` [${p.paymentCodePrefix}]` : '';
      list.push({
        value: p.id,
        label: `${p.name}${shopSuffix}${prefixTag}`,
      });
    }
    for (const s of filteredShops) {
      if (!shopHasProd.has(s.id)) {
        list.push({
          value: `${SHOP_FALLBACK_PREFIX}${s.id}`,
          label: `${s.name} (Chưa có sản phẩm)`,
        });
      }
    }
    return list;
  }, [filteredProducts, filteredShops, shopById]);

  const handleQuickCreate = async (vals: any) => {
    const targetShopId = safeTrim(vals.shopId || modalShopId);
    if (!targetShopId) {
      message.warning('Hãy chọn Nguồn thu trước khi lưu sản phẩm.');
      return;
    }
    setSaving(true);
    try {
      const existingCount = products.filter((p) => p.shopId === targetShopId).length;
      const res = await shopSourcesApi.createProduct(targetShopId, {
        code: safeTrim(vals.code).toUpperCase() || `SP-${String(existingCount + 1).padStart(2, '0')}`,
        name: safeTrim(vals.name),
        itemType: safeTrim(vals.itemType) || defaultItemType || itemTypeOptions[0]?.value || 'goods',
        unit: safeTrim(vals.unit) || 'Lần',
        unitPrice: Math.max(0, Math.round(Number(vals.unitPrice || 0))),
        vatRate: vals.vatRate !== undefined && vals.vatRate !== '' ? Number(vals.vatRate) : 10,
        paymentCodePrefix: safeTrim(vals.paymentCodePrefix).toUpperCase().replace(/[^A-Z]/g, ''),
        status: 'active',
        description: safeTrim(vals.description),
      });
      const created = res.data.product;
      invalidateAllShopProductsCache();
      const refreshed = await fetchAllShopCatalogCached(true);
      setShops(refreshed.shops);
      setProducts(refreshed.products);
      const createdShop = refreshed.shops.find((s) => s.id === targetShopId);
      onChange?.(created.id, targetShopId, created, createdShop);
      form.resetFields();
      setCreateOpen(false);
      message.success(`Đã thêm ${created.name}.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể thêm sản phẩm mới.');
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
          value={effectiveValue}
          style={{ flex: 1, minWidth: 0 }}
          filterOption={matchOptionSearch}
          onChange={(nextVal: string) => {
            const clean = safeTrim(nextVal);
            if (!clean) {
              onChange?.('', '', undefined, undefined);
              return;
            }
            if (clean.startsWith(SHOP_FALLBACK_PREFIX)) {
              const sid = clean.slice(SHOP_FALLBACK_PREFIX.length);
              const shop = shopById.get(sid);
              onChange?.('', sid, undefined, shop);
              return;
            }
            const prod = filteredProducts.find((p) => p.id === clean);
            const sid = prod?.shopId || '';
            const shop = sid ? shopById.get(sid) : undefined;
            onChange?.(clean, sid, prod, shop);
          }}
          options={options}
        />
        {canCreate && !disabled && (
          <Button
            className="ant-btn-square-icon"
            htmlType="button"
            aria-label="Thêm sản phẩm mới"
            title="Thêm sản phẩm mới"
            icon={<PlusOutlined />}
            style={SQUARE_PLUS_STYLE}
            onClick={(e: React.MouseEvent) => {
              e.preventDefault();
              e.stopPropagation();
              const defaultShop = safeTrim(shopId) || (filteredShops.length === 1 ? filteredShops[0].id : '');
              const countInShop = defaultShop ? products.filter((p) => p.shopId === defaultShop).length : products.length;
              setModalShopId(defaultShop);
              form.resetFields();
              form.setFieldsValue({
                shopId: defaultShop || undefined,
                code: `SP-${String(countInShop + 1).padStart(2, '0')}`,
                itemType: defaultItemType || itemTypeOptions[0]?.value || 'goods',
                unit: 'Lần',
                unitPrice: 0,
                vatRate: '10',
                paymentCodePrefix: '',
                description: '',
              });
              setCreateOpen(true);
            }}
          />
        )}
      </div>
      {canCreate && (
        <Modal
          open={createOpen}
          title="Thêm sản phẩm"
          width={640}
          onCancel={() => !saving && setCreateOpen(false)}
          maskClosable={!saving}
          destroyOnClose
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button htmlType="button" disabled={saving} onClick={() => setCreateOpen(false)}>Hủy</Button>
              <Button
                type="primary"
                htmlType="button"
                loading={saving}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => void form.submit()}
              >
                Lưu và chọn
              </Button>
            </div>
          }
        >
          <div onSubmit={(e) => e.stopPropagation()}>
            <Form form={form} layout="vertical" onFinish={handleQuickCreate}>
              <Form.Item
                name="shopId"
                label="Nguồn thu"
                rules={[{ required: true, message: 'Chọn Nguồn thu' }]}
              >
                <ShopSourceSelect
                  companyId={companyId}
                  value={modalShopId || undefined}
                  placeholder="Chọn nguồn thu"
                  onChange={(sid) => {
                    const clean = safeTrim(sid);
                    setModalShopId(clean);
                    form.setFieldsValue({ shopId: clean || undefined });
                  }}
                />
              </Form.Item>
              <Form.Item name="itemType" label="Phân loại kế toán" rules={[{ required: true, message: 'Chọn phân loại' }]}>
                <Select options={itemTypeOptions} />
              </Form.Item>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 14 }}>
                <Form.Item name="code" label="Mã sản phẩm" rules={[{ required: true, message: 'Nhập mã sản phẩm' }]}>
                  <Input placeholder="SP-01" maxLength={40} />
                </Form.Item>
                <Form.Item name="name" label="Tên sản phẩm, dịch vụ" rules={[{ required: true, message: 'Nhập tên sản phẩm' }]}>
                  <Input placeholder="Tên sản phẩm hoặc dịch vụ" maxLength={240} />
                </Form.Item>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14 }}>
                <Form.Item name="unit" label="Đơn vị tính">
                  <Input placeholder="Lần, Gói, Tháng" maxLength={40} />
                </Form.Item>
                <Form.Item name="unitPrice" label="Đơn giá (VND)">
                  <InputNumber min={0} style={{ width: '100%' }} placeholder="0" />
                </Form.Item>
                <Form.Item name="vatRate" label="Thuế suất GTGT">
                  <Select options={SHOP_VAT_OPTIONS} />
                </Form.Item>
              </div>
              <Form.Item name="paymentCodePrefix" label="Tiền tố mã thanh toán">
                <Input placeholder="DH, DONHANG" maxLength={12} />
              </Form.Item>
              <Form.Item name="description" label="Mô tả">
                <Input placeholder="Mô tả ngắn gọn" maxLength={300} />
              </Form.Item>
            </Form>
          </div>
        </Modal>
      )}
    </>
  );
};
