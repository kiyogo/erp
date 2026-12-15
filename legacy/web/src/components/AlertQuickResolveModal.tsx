import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExportOutlined, SaveOutlined, SearchOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Checkbox,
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
import { dataService } from '../services/dataService';
import { emitLocalDomainInvalidation } from '../services/domainEvents';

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
  const [focusedItemId, setFocusedItemId] = useState<string>('');
  const [checkedItemIds, setCheckedItemIds] = useState<string[]>([]);
  const [itemSearch, setItemSearch] = useState<string>('');
  const [metaValues, setMetaValues] = useState<Record<string, any>>({});
  const [activeAlertId, setActiveAlertId] = useState<string>('');
  const [stepCount, setStepCount] = useState<number>(1);
  const [lastCompletedNote, setLastCompletedNote] = useState<string>('');
  const [remainingOpenCount, setRemainingOpenCount] = useState<number | null>(null);

  const hydratePrefill = (data: AlertPrefillResponse) => {
    setPrefill(data);
    setActiveAlertId(data.alert.id);
    setItemSearch('');
    const firstItem = data.affectedItems?.[0];
    setFocusedItemId(firstItem?.id || '');
    setCheckedItemIds(firstItem?.id ? [firstItem.id] : []);
    const init = data.initialValues || {};
    setMetaValues(init);
    form.resetFields();
    form.setFieldsValue(init);
  };

  const loadPrefillById = async (targetAlertId: string, aliveCheck?: () => boolean) => {
    setLoading(true);
    try {
      const res = await alertsApi.getPrefill(targetAlertId);
      if (aliveCheck && !aliveCheck()) return;
      hydratePrefill(res.data);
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
      setFocusedItemId('');
      setCheckedItemIds([]);
      setItemSearch('');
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
          hydratePrefill(res.data);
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

  const affectedItems = prefill?.affectedItems || [];
  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return affectedItems;
    return affectedItems.filter((it) => String(it.label || '').toLowerCase().includes(q));
  }, [affectedItems, itemSearch]);

  const handleFocusAffectedItem = (itemId: string) => {
    setFocusedItemId(itemId);
    const matched = affectedItems.find((it) => it.id === itemId);
    if (matched) {
      setMetaValues(matched.values || {});
      form.setFieldsValue(matched.values || {});
    }
    if (!checkedItemIds.includes(itemId)) {
      setCheckedItemIds((prev) => [...prev, itemId]);
    }
  };

  const toggleItemChecked = (itemId: string, checked: boolean) => {
    if (checked) {
      setCheckedItemIds((prev) => (prev.includes(itemId) ? prev : [...prev, itemId]));
      const matched = affectedItems.find((it) => it.id === itemId);
      if (matched && !focusedItemId) {
        setFocusedItemId(itemId);
        setMetaValues(matched.values || {});
        form.setFieldsValue(matched.values || {});
      }
    } else {
      setCheckedItemIds((prev) => prev.filter((id) => id !== itemId));
    }
  };

  const allFilteredChecked = filteredItems.length > 0 && filteredItems.every((it) => checkedItemIds.includes(it.id));
  const toggleSelectAllFiltered = (checked: boolean) => {
    const filteredIds = filteredItems.map((it) => it.id);
    if (checked) {
      setCheckedItemIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    } else {
      const removeSet = new Set(filteredIds);
      setCheckedItemIds((prev) => prev.filter((id) => !removeSet.has(id)));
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
    if (prefill.dialogKind === 'navigate_generic_issued' || prefill.dialogKind === 'navigate_intermediary_issued') {
      openRouteTarget(prefill.route || '/admin/finance/e-invoice/list?status=intermediary_buyer');
      return;
    }
    const effectiveSelectedIds = affectedItems.length > 1
      ? (checkedItemIds.length > 0 ? checkedItemIds : (focusedItemId ? [focusedItemId] : []))
      : [];

    setSaving(true);
    try {
      const mergedValues = { ...metaValues, ...formVals };
      const { data } = await alertsApi.quickResolve(resolvedId, {
        dialogKind: prefill.dialogKind,
        values: mergedValues,
        selectedItemIds: effectiveSelectedIds,
      });
      const doneMsg = data?.message || 'Đã lưu và cập nhật cảnh báo thành công.';
      message.success(doneMsg);
      void dataService.refreshNotifications();
      emitLocalDomainInvalidation(['alerts', 'contracts', 'hr', 'einvoices', 'cash', 'bank', 'overviews']);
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
  const batchCount = affectedItems.length > 1 ? checkedItemIds.length : 0;
  const submitButtonText = batchCount > 1
    ? `${prefill?.submitLabel || 'Lưu và xử lý'} (${batchCount} mục)`
    : (prefill?.submitLabel || 'Lưu và xử lý');

  return (
    <Modal
      open={open}
      title={stepCount > 1 ? `Bước ${stepCount} - ${displayTitle}` : displayTitle}
      width={affectedItems.length > 1 ? 780 : 680}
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
              {submitButtonText}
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

          {affectedItems.length > 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Checkbox
                    checked={allFilteredChecked}
                    onChange={(e: any) => toggleSelectAllFiltered(Boolean(e?.target?.checked))}
                  >
                    Chọn tất cả ({filteredItems.length})
                  </Checkbox>
                  <Tag color={checkedItemIds.length > 0 ? 'processing' : 'default'}>
                    Đã chọn {checkedItemIds.length} / {affectedItems.length} mục
                  </Tag>
                </div>
                <Input
                  prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
                  placeholder="Tìm trong danh sách cần xử lý..."
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  style={{ width: 260 }}
                  allowClear
                />
              </div>

              <div
                style={{
                  maxHeight: 210,
                  overflowY: 'auto',
                  border: '1px solid var(--border-color, #E2E8F0)',
                  borderRadius: 6,
                  background: '#FFFFFF',
                }}
              >
                {filteredItems.length === 0 ? (
                  <div style={{ padding: '14px 12px', fontSize: 13, color: '#64748B', textAlign: 'center' }}>
                    Không tìm thấy mục nào khớp từ khóa.
                  </div>
                ) : (
                  filteredItems.map((it) => {
                    const isChecked = checkedItemIds.includes(it.id);
                    const isFocused = focusedItemId === it.id;
                    return (
                      <div
                        key={it.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          padding: '7px 11px',
                          borderBottom: '1px solid #F1F5F9',
                          background: isFocused ? '#F0FDFA' : '#FFFFFF',
                          cursor: 'pointer',
                        }}
                        onClick={() => handleFocusAffectedItem(it.id)}
                      >
                        <div onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={isChecked}
                            onChange={(e: any) => toggleItemChecked(it.id, Boolean(e?.target?.checked))}
                          />
                        </div>
                        <span
                          style={{
                            flex: 1,
                            fontSize: 13,
                            color: isFocused ? '#0F766E' : '#1E293B',
                            textDecoration: 'none',
                            lineHeight: 1.4,
                          }}
                        >
                          {it.label}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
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
