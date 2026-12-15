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
  Tag,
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
  alert?: ContextualAlertRecord | null;
  alertCode?: string | null;
  onClose: () => void;
  onResolved: () => void;
  onOpenRoute?: (route: string) => void;
}

export const AlertQuickResolveModal: React.FC<AlertQuickResolveModalProps> = ({
  open,
  alert,
  alertCode,
  onClose,
  onResolved,
  onOpenRoute,
}) => {
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [prefill, setPrefill] = useState<AlertPrefillResponse | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [metaValues, setMetaValues] = useState<Record<string, any>>({});
  const [activeAlertId, setActiveAlertId] = useState<string>('');
  const [stepCount, setStepCount] = useState<number>(1);
  const [lastCompletedNote, setLastCompletedNote] = useState<string>('');
  const [remainingOpenCount, setRemainingOpenCount] = useState<number | null>(null);

  const loadPrefillById = async (targetAlertId: string, aliveCheck?: () => boolean) => {
    setLoading(true);
    try {
      const res = await alertsApi.getPrefill(targetAlertId);
      if (aliveCheck && !aliveCheck()) return;
      const data = res.data;
      setPrefill(data);
      setActiveAlertId(data.alert.id);
      const firstItem = data.affectedItems?.[0];
      setSelectedItemId(firstItem?.id || '');
      const init = data.initialValues || {};
      setMetaValues(init);
      form.resetFields();
      form.setFieldsValue(init);
    } catch (err: any) {
      if (aliveCheck && !aliveCheck()) return;
      message.error(err?.response?.data?.message || 'Không tải được thông tin xử lý cảnh báo.');
    } finally {
      if (!aliveCheck || aliveCheck()) setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || (!alert?.id && !alertCode)) {
      setPrefill(null);
      setSelectedItemId('');
      setMetaValues({});
      setActiveAlertId('');
      setStepCount(1);
      setLastCompletedNote('');
      setRemainingOpenCount(null);
      return;
    }
    let alive = true;
    setStepCount(1);
    setLastCompletedNote('');
    setRemainingOpenCount(null);

    if (alert?.id) {
      void loadPrefillById(alert.id, () => alive);
    } else if (alertCode) {
      setLoading(true);
      void alertsApi.getPrefillByCode(alertCode)
        .then((res) => {
          if (!alive) return;
          const data = res.data;
          setPrefill(data);
          setActiveAlertId(data.alert.id);
          const firstItem = data.affectedItems?.[0];
          setSelectedItemId(firstItem?.id || '');
          const init = data.initialValues || {};
          setMetaValues(init);
          form.resetFields();
          form.setFieldsValue(init);
        })
        .catch((err: any) => {
          if (!alive) return;
          message.error(err?.response?.data?.message || 'Cảnh báo này không còn hiệu lực hoặc đã được xử lý.');
          onClose();
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }
    return () => { alive = false; };
  }, [open, alert?.id, alertCode]);

  const handleSelectAffectedItem = (itemId: string) => {
    setSelectedItemId(itemId);
    const matched = prefill?.affectedItems?.find((it) => it.id === itemId);
    if (matched) {
      setMetaValues(matched.values || {});
      form.setFieldsValue(matched.values || {});
    }
  };

  const openRouteTarget = (targetRoute: string) => {
    if (!targetRoute) return;
    onClose();
    if (onOpenRoute) {
      onOpenRoute(targetRoute);
    } else {
      navigate(targetRoute);
    }
  };

  const handleSubmit = async (formVals: Record<string, any>) => {
    const resolvedId = activeAlertId || prefill?.alert?.id || alert?.id;
    if (!resolvedId || !prefill) return;
    if (prefill.dialogKind === 'navigate_generic_issued') {
      openRouteTarget(prefill.route || '/admin/finance/e-invoice/list?status=generic_item');
      return;
    }
    setSaving(true);
    try {
      const mergedValues = { ...metaValues, ...formVals };
      const { data } = await alertsApi.quickResolve(resolvedId, {
        dialogKind: prefill.dialogKind,
        values: mergedValues,
      });
      const doneMsg = data?.message || 'Đã lưu và cập nhật cảnh báo thành công.';
      message.success(doneMsg);
      onResolved();

      if (data?.nextAlert?.id) {
        setLastCompletedNote(doneMsg);
        setStepCount((s) => s + 1);
        setRemainingOpenCount(typeof data.remainingOpenCount === 'number' ? data.remainingOpenCount : null);
        await loadPrefillById(data.nextAlert.id);
      } else {
        onClose();
      }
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

  const targetRoute = prefill?.route || alert?.actionPayload?.route || '';
  const displayTitle = prefill?.dialogTitle || alert?.title || 'Xử lý cảnh báo nghiệp vụ';

  return (
    <Modal
      open={open}
      title={stepCount > 1 ? `Bước ${stepCount} - ${displayTitle}` : displayTitle}
      width={680}
      onCancel={onClose}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {targetRoute && (
              <Button icon={<ExportOutlined />} onClick={() => openRouteTarget(targetRoute)}>
                Mở trang chi tiết
              </Button>
            )}
            {remainingOpenCount !== null && remainingOpenCount > 0 && (
              <Tag color="warning">Còn {remainingOpenCount} cảnh báo đang mở</Tag>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={onClose} disabled={saving}>
              {stepCount > 1 ? 'Để sau' : 'Hủy'}
            </Button>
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
          {lastCompletedNote && (
            <Alert
              type="success"
              showIcon
              message={`Hoàn tất bước ${stepCount - 1}: ${lastCompletedNote}`}
              description="Hệ thống tự động mở bước xử lý tiếp theo bên dưới. Bạn có thể tiếp tục hoặc bấm Để sau."
            />
          )}

          <Alert
            type={prefill.alert.severity === 'error' || prefill.alert.severity === 'blocker' ? 'error' : 'warning'}
            showIcon
            message={prefill.alert.title}
            description={prefill.hint || prefill.alert.message}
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
