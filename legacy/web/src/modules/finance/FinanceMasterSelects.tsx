import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PlusOutlined } from '@ant-design/icons';
import { Button, Form, Input, Modal, Select, message } from '../../custom-ui';
import {
  chartOfAccountsApi,
  financeBankAccountsApi,
  FinanceBankAccount,
} from '../../api/endpoints';
import { dataService, generateEntityUuid } from '../../services/dataService';
import { createSystemCode } from '../../utils/systemCode';

const safeTrim = (v: unknown) => String(v ?? '').trim();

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

export interface CoaAccountRecord {
  key: string;
  code: string;
  name: string;
  parentCode?: string;
  accountType?: string;
  isGroup?: boolean;
  status?: string;
}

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

/** Chọn tài khoản ngân hàng (hoặc quỹ tiền mặt) dùng chung toàn ERP, kèm nút + thêm nhanh tại chỗ. */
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
  const [accounts, setAccounts] = useState<FinanceBankAccount[]>([]);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    try {
      const res = await financeBankAccountsApi.getAll();
      setAccounts(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch {
      // Keep existing state on transient error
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
        label: `${a.bankName} · ${a.accountNumber}${a.accountHolder ? ` (${a.accountHolder})` : ''}`,
      }));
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

  const handleQuickCreate = async () => {
    try {
      const vals = await form.validateFields();
      const balance = Math.max(0, Math.round(Number(vals.balance || 0)));
      setSaving(true);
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
      if (error?.errorFields) return;
      message.error(error?.response?.data?.message || 'Không thể thêm nhanh tài khoản ngân hàng.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', ...style }}>
      <Select
        showSearch
        allowClear={allowClear}
        disabled={disabled}
        value={value || undefined}
        placeholder={placeholder}
        onChange={(v) => handleSelect(v || '')}
        options={options}
        style={{ flex: 1, minWidth: 0 }}
        filterOption={(input, option) =>
          String(option?.label || '').toLowerCase().includes(input.toLowerCase())
        }
      />
      <Button
        icon={<PlusOutlined />}
        disabled={disabled}
        aria-label="Thêm nhanh tài khoản ngân hàng"
        title="Thêm nhanh tài khoản ngân hàng"
        onClick={() => {
          form.setFieldsValue({ currency: 'VND', balance: 0, branch: 'Hội sở' });
          setOpen(true);
        }}
      />
      <Modal
        open={open}
        title="Thêm nhanh tài khoản ngân hàng"
        onCancel={() => !saving && setOpen(false)}
        onOk={() => void handleQuickCreate()}
        okText="Lưu và chọn"
        confirmLoading={saving}
        destroyOnClose
      >
        <Form form={form} layout="vertical">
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
          <Form.Item name="balance" label="Số dư đầu kỳ (VND)" rules={[{ required: true, message: 'Nhập số dư ban đầu (có thể nhập 0)' }]}>
            <Input type="number" min={0} step="1000" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

type InventorySelectProps = {
  value?: string;
  onChange?: (value: string) => void;
  onSelectItem?: (item?: FinanceInventoryRecord) => void;
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
  style?: React.CSSProperties;
};

/** Chọn hàng hóa hoặc dịch vụ dùng chung từ Kho hàng, kèm nút + thêm nhanh không làm mất chứng từ đang nhập. */
export const InventoryItemSelect: React.FC<InventorySelectProps> = ({
  value,
  onChange,
  onSelectItem,
  allowClear = true,
  disabled = false,
  placeholder = 'Chọn hàng hóa, dịch vụ',
  style,
}) => {
  const [items, setItems] = useState<FinanceInventoryRecord[]>(() =>
    (dataService.getGenericData('finance_inventory') as FinanceInventoryRecord[]) || [],
  );
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    try {
      const rows = await dataService.refreshGenericData('finance_inventory');
      if (Array.isArray(rows)) setItems(rows as FinanceInventoryRecord[]);
    } catch {
      // Keep cached items on transient failure
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const options = useMemo(
    () =>
      items.map((item) => ({
        value: item.key,
        label: `${item.sku ? `${item.sku} · ` : ''}${item.name}${item.unit ? ` (${item.unit})` : ''}`,
      })),
    [items],
  );

  const handleQuickCreate = async () => {
    try {
      const vals = await form.validateFields();
      setSaving(true);
      const sku = safeTrim(vals.sku).toUpperCase() || createSystemCode('HH');
      const payload = {
        key: generateEntityUuid(),
        sku,
        name: safeTrim(vals.name),
        unit: safeTrim(vals.unit) || 'Cái',
        unitPrice: Math.max(0, Math.round(Number(vals.unitPrice || 0))),
        costPrice: Math.max(0, Math.round(Number(vals.costPrice ?? vals.unitPrice ?? 0))),
        stockQty: 0,
        category: safeTrim(vals.category) || 'Hàng hóa',
        status: 'Còn hàng',
      };
      const created = (await dataService.createGenericRecord('finance_inventory', payload)) as FinanceInventoryRecord | undefined;
      await load();
      const picked = created || (payload as FinanceInventoryRecord);
      onChange?.(picked.key);
      onSelectItem?.(picked);
      message.success(`Đã thêm nhanh mặt hàng ${picked.name}.`);
      form.resetFields();
      setOpen(false);
    } catch (error: any) {
      if (error?.errorFields) return;
      message.error(error?.response?.data?.message || 'Không thể thêm nhanh hàng hóa.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', ...style }}>
      <Select
        showSearch
        allowClear={allowClear}
        disabled={disabled}
        value={value || undefined}
        placeholder={placeholder}
        onChange={(key) => {
          const clean = safeTrim(key);
          onChange?.(clean);
          onSelectItem?.(items.find((i) => i.key === clean));
        }}
        options={options}
        style={{ flex: 1, minWidth: 0 }}
        filterOption={(input, option) =>
          String(option?.label || '').toLowerCase().includes(input.toLowerCase())
        }
      />
      <Button
        icon={<PlusOutlined />}
        disabled={disabled}
        aria-label="Thêm nhanh hàng hóa hoặc dịch vụ"
        title="Thêm nhanh hàng hóa hoặc dịch vụ"
        onClick={() => {
          form.setFieldsValue({ unit: 'Cái', category: 'Hàng hóa', unitPrice: 0, costPrice: 0 });
          setOpen(true);
        }}
      />
      <Modal
        open={open}
        title="Thêm nhanh hàng hóa hoặc dịch vụ"
        onCancel={() => !saving && setOpen(false)}
        onOk={() => void handleQuickCreate()}
        okText="Lưu và chọn"
        confirmLoading={saving}
        destroyOnClose
      >
        <Form form={form} layout="vertical">
          <Form.Item name="sku" label="Mã hàng hóa (SKU)">
            <Input placeholder="Để trống hệ thống tự sinh mã" />
          </Form.Item>
          <Form.Item name="name" label="Tên hàng hóa hoặc dịch vụ" rules={[{ required: true, message: 'Nhập tên hàng hóa hoặc dịch vụ' }]}>
            <Input placeholder="Ví dụ: Máy chủ VPS, Dịch vụ bảo trì" />
          </Form.Item>
          <Form.Item name="unit" label="Đơn vị tính" rules={[{ required: true, message: 'Nhập đơn vị tính' }]}>
            <Input placeholder="Cái, Gói, Tháng, Kg" />
          </Form.Item>
          <Form.Item name="category" label="Nhóm">
            <Select
              options={[
                { value: 'Hàng hóa', label: 'Hàng hóa tồn kho' },
                { value: 'Dịch vụ', label: 'Dịch vụ' },
                { value: 'Nguyên vật liệu', label: 'Nguyên vật liệu' },
              ]}
            />
          </Form.Item>
          <Form.Item name="unitPrice" label="Đơn giá bán tham chiếu (VND)">
            <Input type="number" min={0} step="1000" />
          </Form.Item>
          <Form.Item name="costPrice" label="Đơn giá vốn tham chiếu (VND)">
            <Input type="number" min={0} step="1000" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

type DepartmentSelectProps = {
  value?: string;
  onChange?: (value: string) => void;
  valueKey?: 'id' | 'name';
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
  style?: React.CSSProperties;
};

/** Chọn phòng ban hoặc bộ phận từ Quản trị doanh nghiệp (business_org_units), kèm nút + thêm nhanh. */
export const DepartmentSelect: React.FC<DepartmentSelectProps> = ({
  value,
  onChange,
  valueKey = 'name',
  allowClear = true,
  disabled = false,
  placeholder = 'Chọn phòng ban, bộ phận',
  style,
}) => {
  const [units, setUnits] = useState<OrgUnitRecord[]>(() =>
    (dataService.getGenericData('business_org_units') as OrgUnitRecord[]) || [],
  );
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    try {
      const rows = await dataService.refreshGenericData('business_org_units');
      if (Array.isArray(rows)) setUnits(rows as OrgUnitRecord[]);
    } catch {
      // Keep cached data
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const options = useMemo(
    () =>
      units
        .filter((u) => safeTrim(u.name || u.unitName || u.code || u.key))
        .map((u) => {
          const title = safeTrim(u.name || u.unitName || u.code || u.key);
          const optVal = valueKey === 'id' ? u.key : title;
          return {
            value: optVal,
            label: u.code ? `${u.code} · ${title}` : title,
          };
        }),
    [units, valueKey],
  );

  const handleQuickCreate = async () => {
    try {
      const vals = await form.validateFields();
      setSaving(true);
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
      const pickedVal = valueKey === 'id' ? (created?.key || idKey) : (created?.name || name);
      onChange?.(pickedVal);
      message.success(`Đã thêm nhanh đơn vị ${name}.`);
      form.resetFields();
      setOpen(false);
    } catch (error: any) {
      if (error?.errorFields) return;
      message.error(error?.response?.data?.message || 'Không thể thêm nhanh phòng ban.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', ...style }}>
      <Select
        showSearch
        allowClear={allowClear}
        disabled={disabled}
        value={value || undefined}
        placeholder={placeholder}
        onChange={(v) => onChange?.(safeTrim(v))}
        options={options}
        style={{ flex: 1, minWidth: 0 }}
        filterOption={(input, option) =>
          String(option?.label || '').toLowerCase().includes(input.toLowerCase())
        }
      />
      <Button
        icon={<PlusOutlined />}
        disabled={disabled}
        aria-label="Thêm nhanh phòng ban"
        title="Thêm nhanh phòng ban"
        onClick={() => setOpen(true)}
      />
      <Modal
        open={open}
        title="Thêm nhanh phòng ban hoặc bộ phận"
        onCancel={() => !saving && setOpen(false)}
        onOk={() => void handleQuickCreate()}
        okText="Lưu và chọn"
        confirmLoading={saving}
        destroyOnClose
      >
        <Form form={form} layout="vertical">
          <Form.Item name="code" label="Mã đơn vị">
            <Input placeholder="Ví dụ: KT, KD, KHO" />
          </Form.Item>
          <Form.Item name="name" label="Tên phòng ban" rules={[{ required: true, message: 'Nhập tên phòng ban' }]}>
            <Input placeholder="Ví dụ: Phòng Tài chính Kế toán" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

type CoaSelectProps = {
  value?: string;
  onChange?: (value: string) => void;
  leafOnly?: boolean;
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
  style?: React.CSSProperties;
};

/** Chọn tài khoản kế toán chuẩn từ Hệ thống tài khoản hiện hành, kèm nút + thêm nhanh tài khoản chi tiết. */
export const CoaAccountSelect: React.FC<CoaSelectProps> = ({
  value,
  onChange,
  leafOnly = true,
  allowClear = true,
  disabled = false,
  placeholder = 'Chọn tài khoản kế toán',
  style,
}) => {
  const [accounts, setAccounts] = useState<CoaAccountRecord[]>(() =>
    (dataService.getGenericData('finance_chart_of_accounts') as CoaAccountRecord[]) || [],
  );
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importingTemplate, setImportingTemplate] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    try {
      const rows = await dataService.refreshGenericData('finance_chart_of_accounts');
      if (Array.isArray(rows)) setAccounts(rows as CoaAccountRecord[]);
    } catch {
      // Keep cached data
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
  }, [load]);

  const parentCodes = useMemo(() => {
    const set = new Set<string>();
    for (const acc of accounts) {
      const p = safeTrim(acc.parentCode);
      if (p) set.add(p);
    }
    return set;
  }, [accounts]);

  const options = useMemo(
    () =>
      accounts
        .filter((a) => !/ngừng|khóa/i.test(String(a.status || '')) || a.code === value)
        .filter((a) => !leafOnly || (!a.isGroup && !parentCodes.has(a.code)) || a.code === value)
        .sort((a, b) => String(a.code).localeCompare(String(b.code)))
        .map((a) => ({
          value: a.code,
          label: `${a.code} - ${a.name}`,
        })),
    [accounts, leafOnly, parentCodes, value],
  );

  const handleQuickCreate = async () => {
    try {
      const vals = await form.validateFields();
      setSaving(true);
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
      onChange?.(code);
      message.success(`Đã thêm nhanh tài khoản ${code}.`);
      form.resetFields();
      setOpen(false);
    } catch (error: any) {
      if (error?.errorFields) return;
      message.error(error?.response?.data?.message || 'Không thể thêm tài khoản kế toán.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', ...style }}>
      <Select
        showSearch
        allowClear={allowClear}
        disabled={disabled}
        value={value || undefined}
        placeholder={placeholder}
        onChange={(v) => onChange?.(safeTrim(v))}
        options={options}
        style={{ flex: 1, minWidth: 0 }}
        filterOption={(input, option) =>
          String(option?.label || '').toLowerCase().includes(input.toLowerCase())
        }
      />
      <Button
        icon={<PlusOutlined />}
        disabled={disabled}
        aria-label="Thêm nhanh tài khoản kế toán"
        title="Thêm nhanh tài khoản chi tiết"
        onClick={() => {
          form.setFieldsValue({ accountType: 'Chi phí' });
          setOpen(true);
        }}
      />
      <Modal
        open={open}
        title="Thêm nhanh tài khoản kế toán chi tiết"
        onCancel={() => !saving && setOpen(false)}
        onOk={() => void handleQuickCreate()}
        okText="Lưu và chọn"
        confirmLoading={saving}
        destroyOnClose
      >
        {accounts.length === 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Danh mục tài khoản sổ cái hiện chưa được nạp.</span>
            <Button
              type="primary"
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              loading={importingTemplate}
              onClick={() => void handleImportStandardChart()}
            >
              Nạp danh mục chuẩn
            </Button>
          </div>
        )}
        <Form form={form} layout="vertical">
          <Form.Item name="code" label="Số hiệu tài khoản" rules={[{ required: true, message: 'Nhập số hiệu tài khoản' }]}>
            <Input placeholder="Ví dụ: 64271, 1311" />
          </Form.Item>
          <Form.Item name="name" label="Tên tài khoản" rules={[{ required: true, message: 'Nhập tên tài khoản' }]}>
            <Input placeholder="Ví dụ: Chi phí thuê máy chủ" />
          </Form.Item>
          <Form.Item name="parentCode" label="Tài khoản cấp trên">
            <Input placeholder="Ví dụ: 6427 hoặc 131" />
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
        </Form>
      </Modal>
    </div>
  );
};
