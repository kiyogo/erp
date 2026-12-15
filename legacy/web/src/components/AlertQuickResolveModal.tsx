import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExportOutlined, SaveOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Spin,
  message,
} from '../custom-ui';
import {
  alertsApi,
  type AlertPrefillField,
  type AlertPrefillResponse,
  type ContextualAlertRecord,
} from '../api/endpoints';
import {
  BankAccountSelect,
  CoaAccountSelect,
  DepartmentSelect,
  ShopSourceSelect,
} from '../modules/finance/FinanceMasterSelects';

export interface AlertQuickResolveModalProps {
  open: boolean;
  alert: ContextualAlertRecord | null;
  onClose: () => void;
  onResolved: () => void;
}

export const AlertQuickResolveModal: React.FC<AlertQuickResolveModalProps> = ({
  open,
  alert,
  onClose,
  onResolved,
}) => {
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [prefill, setPrefill] = useState<AlertPrefillResponse | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [metaValues, setMetaValues] = useState<Record<string, any>>({});

  useEffect(() => {
    if (!open || !alert?.id) {
      setPrefill(null);
      setSelectedItemId('');
      setMetaValues({});
      return;
    }
    let alive = true;
    setLoading(true);
    void alertsApi.getPrefill(alert.id)
      .then((res) => {
        if (!alive) return;
        const data = res.data;
        setPrefill(data);
        const firstItem = data.affectedItems?.[0];
        setSelectedItemId(firstItem?.id || '');
        const init = data.initialValues || {};
        setMetaValues(init);
        form.resetFields();
        form.setFieldsValue(init);
      })
      .catch((err: any) => {
        if (!alive) return;
        message.error(err?.response?.data?.message || 'Không tải được thông tin xử lý cảnh báo.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [open, alert?.id]);

  const handleSelectAffectedItem = (itemId: string) => {
    setSelectedItemId(itemId);
    const matched = prefill?.affectedItems?.find((it) => it.id === itemId);
    if (matched) {
      setMetaValues(matched.values || {});
      form.setFieldsValue(matched.values || {});
    }
  };

  const handleSubmit = async (formVals: Record<string, any>) => {
    if (!alert || !prefill) return;
    if (prefill.dialogKind === 'navigate_generic_issued') {
      const targetRoute = prefill.route || '/admin/finance/e-invoice/list?status=generic_item';
      onClose();
      navigate(targetRoute);
      return;
    }
    setSaving(true);
    try {
      const mergedValues = { ...metaValues, ...formVals };
      const { data } = await alertsApi.quickResolve(alert.id, {
        dialogKind: prefill.dialogKind,
        values: mergedValues,
      });
      message.success(data?.message || 'Đã lưu và cập nhật cảnh báo thành công.');
      onClose();
      onResolved();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể thực hiện xử lý cảnh báo.');
    } finally {
      setSaving(false);
    }
  };

  const renderFieldControl = (field: AlertPrefillField) => {
    if (field.type === 'number') {
      return (
        <InputNumber
          style={{ width: '100%' }}
          min={0}
          disabled={field.disabled}
          placeholder={field.placeholder}
        />
      );
    }
    if (field.type === 'date') {
      return (
        <DatePicker
          style={{ width: '100%' }}
          disabled={field.disabled}
          placeholder={field.placeholder || 'Chọn ngày'}
        />
      );
    }
    if (field.type === 'select') {
      return (
        <Select
          disabled={field.disabled}
          placeholder={field.placeholder}
          options={field.options || []}
        />
      );
    }
    if (field.type === 'department_select') {
      return (
        <DepartmentSelect
          valueKey={field.valueKey || 'id'}
          disabled={field.disabled}
          placeholder={field.placeholder || 'Chọn đơn vị trực thuộc'}
          onSelectDepartment={(unit) => {
            setMetaValues((prev) => ({ ...prev, orgUnitName: unit?.name || '' }));
          }}
          onCreated={(unit) => {
            setMetaValues((prev) => ({ ...prev, orgUnitName: unit?.name || '' }));
          }}
        />
      );
    }
    if (field.type === 'shop_select') {
      return (
        <ShopSourceSelect
          disabled={field.disabled}
          placeholder={field.placeholder || 'Chọn nguồn thu'}
        />
      );
    }
    if (field.type === 'bank_select') {
      return (
        <BankAccountSelect
          disabled={field.disabled}
          placeholder={field.placeholder || 'Chọn tài khoản ngân hàng'}
        />
      );
    }
    if (field.type === 'coa_select') {
      return (
        <CoaAccountSelect
          disabled={field.disabled}
          placeholder={field.placeholder || 'Chọn tài khoản kế toán'}
        />
      );
    }
    return (
      <Input
        disabled={field.disabled}
        placeholder={field.placeholder}
      />
    );
  };

  const handleOpenFullPage = () => {
    const targetRoute = prefill?.route || alert?.actionPayload?.route || '';
    if (!targetRoute) return;
    onClose();
    navigate(targetRoute);
  };

  return (
    <Modal
      open={open}
      title={prefill?.dialogTitle || alert?.title || 'Xử lý cảnh báo nghiệp vụ'}
      width={680}
      onCancel={onClose}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
          <div>
            {(prefill?.route || alert?.actionPayload?.route) && (
              <Button icon={<ExportOutlined />} onClick={handleOpenFullPage}>
                Mở trang chi tiết
              </Button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={onClose} disabled={saving}>Hủy</Button>
            <Button
              type="primary"
              icon={<SaveOutlined />}
              loading={saving}
              disabled={loading || !prefill}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void form.submit()}
            >
              {prefill?.submitLabel || 'Lưu và xử lý'}
            </Button>
          </div>
        </div>
      }
    >
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '28px 0' }}>
          <Spin />
        </div>
      ) : prefill ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Alert
            type={alert?.severity === 'error' || alert?.severity === 'blocker' ? 'error' : 'warning'}
            showIcon
            message={alert?.title}
            description={prefill.hint || alert?.message}
          />

          {prefill.affectedItems.length > 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                Chọn bản ghi cần xử lý ({prefill.affectedItems.length} mục phát hiện)
              </span>
              <Select
                showSearch
                value={selectedItemId || undefined}
                onChange={(val: string) => handleSelectAffectedItem(val)}
                options={prefill.affectedItems.map((it) => ({ value: it.id, label: it.label }))}
                style={{ width: '100%' }}
              />
            </div>
          )}

          <Form form={form} layout="vertical" onFinish={handleSubmit}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              {prefill.fields.map((field) => (
                <Form.Item
                  key={field.name}
                  name={field.name}
                  label={field.label}
                  rules={field.required ? [{ required: true, message: `Vui lòng nhập ${field.label.toLowerCase()}` }] : undefined}
                  style={field.span === 2 ? { gridColumn: '1 / -1' } : undefined}
                >
                  {renderFieldControl(field)}
                </Form.Item>
              ))}
            </div>
          </Form>
        </div>
      ) : null}
    </Modal>
  );
};
