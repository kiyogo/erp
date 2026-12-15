import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  DeleteOutlined,
  ExportOutlined,
  EyeOutlined,
  FileTextOutlined,
  LinkOutlined,
  PaperClipOutlined,
  SafetyCertificateOutlined,
  SaveOutlined,
  SearchOutlined,
  UploadOutlined,
} from '@ant-design/icons';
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
  type AlertEvidenceAttachmentRecord,
  type AlertPrefillAffectedItem,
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
import { KTable } from './KTable';
import { DocumentLinkInspectorModal } from './DocumentLinkInspectorModal';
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

const INTERMEDIARY_BUYER_RE = /\b(?:vi\s+)?momo\b|dich\s+vu\s+di\s+dong\s+truc\s+tuyen|\bshopeepay\b|\bairpay\b|\bzalopay\b|cong\s+ty\s+(?:co\s+phan\s+)?zion\b|\bvnpay\b|vnpt[\s-]*(?:media|pay|money)|viettel\s*(?:pay|money)|\bpayoo\b|\bbaokim\b|\bnganluong\b|\bonepay\b|\b9pay\b|\bappotapay\b|\balepay\b|\bfoxpay\b|\bpay2s\b|\bsepay\b|\bpayos\b|\bcasso\b|\bnapas\b|\bthesieure\b|\bgachthe1s\b|\bmoca\b|\bgrabpay\b|\bsmartpay\b|\bvimo\b|\bsenpay\b|\btruemoney\b|\bvtcpay\b/i;

function foldVi(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

function isIntermediaryClient(raw: string): boolean {
  const f = foldVi(raw);
  return Boolean(f && INTERMEDIARY_BUYER_RE.test(f));
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được tệp bằng chứng.'));
    reader.onload = () => {
      const s = String(reader.result || '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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
  const evidenceFileInputRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [prefill, setPrefill] = useState<AlertPrefillResponse | null>(null);
  const [checkedItemIds, setCheckedItemIds] = useState<string[]>([]);
  const [itemSearch, setItemSearch] = useState<string>('');
  const [tablePage, setTablePage] = useState<number>(1);
  const [tablePageSize, setTablePageSize] = useState<number>(20);
  const [metaValues, setMetaValues] = useState<Record<string, any>>({});
  const [activeAlertId, setActiveAlertId] = useState<string>('');
  const [stepCount, setStepCount] = useState<number>(1);
  const [lastCompletedNote, setLastCompletedNote] = useState<string>('');
  const [remainingOpenCount, setRemainingOpenCount] = useState<number | null>(null);
  const [viewingItem, setViewingItem] = useState<AlertPrefillAffectedItem | null>(null);
  const [inspectLinkTarget, setInspectLinkTarget] = useState<{ entityType: string; entityId: string; title: string } | null>(null);
  const [uploadedAttachments, setUploadedAttachments] = useState<AlertEvidenceAttachmentRecord[]>([]);
  const [linkedEvidenceId, setLinkedEvidenceId] = useState<string>('');
  const [evidenceDocumentNumber, setEvidenceDocumentNumber] = useState<string>('');
  const [evidenceNote, setEvidenceNote] = useState<string>('');
  const [buyerFieldWarning, setBuyerFieldWarning] = useState<string>('');

  const hydratePrefill = (data: AlertPrefillResponse) => {
    setPrefill(data);
    setActiveAlertId(data.alert.id);
    setItemSearch('');
    setTablePage(1);
    setViewingItem(null);
    setUploadedAttachments([]);
    setLinkedEvidenceId('');
    setEvidenceDocumentNumber('');
    setEvidenceNote('');
    const firstItem = data.affectedItems?.[0];
    setCheckedItemIds(firstItem?.id ? [firstItem.id] : []);
    const init = data.initialValues || {};
    setMetaValues(init);
    const candidateBuyer = String(init.partnerName || init.buyerName || init.counterparty || '');
    setBuyerFieldWarning(isIntermediaryClient(candidateBuyer) ? candidateBuyer : '');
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
      setCheckedItemIds([]);
      setItemSearch('');
      setTablePage(1);
      setMetaValues({});
      setActiveAlertId('');
      setStepCount(1);
      setLastCompletedNote('');
      setRemainingOpenCount(null);
      setViewingItem(null);
      setUploadedAttachments([]);
      setLinkedEvidenceId('');
      setEvidenceDocumentNumber('');
      setEvidenceNote('');
      setBuyerFieldWarning('');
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
  const totalAffectedCount = prefill?.totalAffectedCount ?? affectedItems.length;
  const guide = prefill?.complianceGuide;
  const requiresEvidence = Boolean(guide?.requiresEvidence);
  const existingEvidenceOptions = prefill?.existingEvidenceOptions || [];
  const hasAmountColumn = useMemo(
    () => affectedItems.some((it) => typeof it.amount === 'number' && it.amount > 0),
    [affectedItems],
  );

  const filteredItems = useMemo(() => {
    const q = foldVi(itemSearch.trim());
    if (!q) return affectedItems;
    return affectedItems.filter((it) => {
      const hay = foldVi(`${it.code || ''} ${it.date || ''} ${it.party || ''} ${it.summary || ''} ${it.warningTag || ''} ${it.evidenceSummary || ''} ${it.label || ''}`);
      return hay.includes(q);
    });
  }, [affectedItems, itemSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / tablePageSize));
  const safePage = Math.min(tablePage, totalPages);
  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * tablePageSize;
    return filteredItems.slice(start, start + tablePageSize);
  }, [filteredItems, safePage, tablePageSize]);

  const allFilteredChecked = filteredItems.length > 0 && filteredItems.every((it) => checkedItemIds.includes(it.id));

  const toggleSelectAllFiltered = () => {
    const filteredIds = filteredItems.map((it) => it.id);
    if (allFilteredChecked) {
      const removeSet = new Set(filteredIds);
      setCheckedItemIds((prev) => prev.filter((id) => !removeSet.has(id)));
    } else {
      setCheckedItemIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const handleLoadItemIntoForm = (item: AlertPrefillAffectedItem) => {
    const vals = item.values || {};
    setMetaValues(vals);
    form.setFieldsValue(vals);
    const candidateBuyer = String(vals.partnerName || vals.buyerName || vals.counterparty || '');
    setBuyerFieldWarning(isIntermediaryClient(candidateBuyer) ? candidateBuyer : '');
    if (!checkedItemIds.includes(item.id)) {
      setCheckedItemIds((prev) => [...prev, item.id]);
    }
    setViewingItem(null);
    message.success(`Đã đưa thông tin ${item.code || item.label} xuống biểu mẫu.`);
  };

  const handleUploadEvidenceFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (!files.length || !prefill) return;
    setUploadingEvidence(true);
    try {
      const added: AlertEvidenceAttachmentRecord[] = [];
      for (const file of files) {
        if (file.size > 10 * 1024 * 1024) {
          message.error(`Tệp "${file.name}" vượt quá 10 MB.`);
          continue;
        }
        const b64 = await readFileAsBase64(file);
        const { data } = await alertsApi.uploadEvidence({
          alertId: activeAlertId || prefill.alert.id,
          alertCode: prefill.alert.alertCode,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          contentBase64: b64,
          documentNumber: evidenceDocumentNumber.trim(),
          note: evidenceNote.trim(),
        });
        if (data?.attachment) added.push(data.attachment);
      }
      if (added.length > 0) {
        setUploadedAttachments((prev) => [...prev, ...added]);
        message.success(`Đã tải lên ${added.length} tệp bằng chứng đối chiếu.`);
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Tải tệp bằng chứng thất bại.');
    } finally {
      setUploadingEvidence(false);
    }
  };

  const handleRemoveEvidence = async (attId: string) => {
    try {
      await alertsApi.deleteEvidence(attId);
      setUploadedAttachments((prev) => prev.filter((a) => a.id !== attId));
    } catch {
      setUploadedAttachments((prev) => prev.filter((a) => a.id !== attId));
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

  const hasValidEvidence = !requiresEvidence || uploadedAttachments.length > 0 || Boolean(linkedEvidenceId);

  const handleSubmit = async (formVals: Record<string, any>) => {
    const resolvedId = activeAlertId || prefill?.alert?.id || alert?.id;
    if (!resolvedId || !prefill) return;
    if (prefill.dialogKind === 'navigate_generic_issued' || prefill.dialogKind === 'navigate_intermediary_issued') {
      openRouteTarget(prefill.route || '/admin/finance/e-invoice/list?status=intermediary_buyer');
      return;
    }
    if (requiresEvidence && !hasValidEvidence) {
      message.error('Nghiệp vụ kế toán này bắt buộc phải tải lên tệp bằng chứng (PDF/XML/Ảnh/Excel) hoặc chọn chứng từ gốc có sẵn trong hệ thống theo Luật Kế toán 88/2015/QH13.');
      return;
    }
    if (affectedItems.length > 0 && checkedItemIds.length === 0) {
      message.error('Vui lòng tích chọn ít nhất 1 mục trong danh sách cần xử lý.');
      return;
    }

    const effectiveSelectedIds = affectedItems.length > 0 ? checkedItemIds : [];
    setSaving(true);
    try {
      const mergedValues = { ...metaValues, ...formVals };
      const { data } = await alertsApi.quickResolve(resolvedId, {
        dialogKind: prefill.dialogKind,
        values: mergedValues,
        selectedItemIds: effectiveSelectedIds,
        evidenceAttachmentIds: uploadedAttachments.map((a) => a.id),
        linkedEvidenceId: linkedEvidenceId || undefined,
        evidenceDocumentNumber: evidenceDocumentNumber.trim() || undefined,
        evidenceNote: evidenceNote.trim() || undefined,
      });
      const doneMsg = data?.message || 'Đã lưu và cập nhật cảnh báo thành công.';
      message.success(doneMsg);
      void dataService.refreshNotifications();
      emitLocalDomainInvalidation(['alerts', 'contracts', 'hr', 'einvoices', 'cash', 'bank', 'sales', 'purchasing', 'overviews']);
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
    const isBuyerField = ['partnerName', 'buyerName', 'counterparty', 'defaultBuyerName'].includes(field.name);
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
        onChange={isBuyerField ? (e) => setBuyerFieldWarning(isIntermediaryClient(e.target.value) ? e.target.value : '') : undefined}
      />
    );
  };

  const targetRoute = prefill?.route || alert?.actionPayload?.route || '';
  const displayTitle = prefill?.dialogTitle || alert?.title || 'Xử lý cảnh báo nghiệp vụ';
  const batchCount = affectedItems.length > 0 ? checkedItemIds.length : 0;
  const isNavOnly = prefill?.dialogKind === 'navigate_generic_issued' || prefill?.dialogKind === 'navigate_intermediary_issued';
  const submitButtonText = !isNavOnly && batchCount > 1
    ? `${prefill?.submitLabel || 'Lưu và xử lý'} (${batchCount} mục)`
    : (prefill?.submitLabel || 'Lưu và xử lý');

  const tableColumns = [
    {
      title: 'Mã chứng từ',
      key: 'code',
      width: 210,
      render: (_: any, row: AlertPrefillAffectedItem) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ color: '#009688', fontSize: 13 }}>{row.code || row.id}</span>
          {row.evidenceSummary && (
            <span style={{ fontSize: 12, color: '#64748B' }}>{row.evidenceSummary}</span>
          )}
        </div>
      ),
    },
    {
      title: 'Ngày',
      dataIndex: 'date',
      key: 'date',
      width: 105,
      render: (v: string) => <span style={{ fontSize: 12.5, color: '#475569' }}>{v || '-'}</span>,
    },
    {
      title: 'Đối tượng và Khách hàng',
      key: 'party',
      width: 220,
      render: (_: any, row: AlertPrefillAffectedItem) => {
        const badInter = isIntermediaryClient(row.party || '');
        return (
          <span style={{ color: badInter || row.severity === 'error' ? '#B91C1C' : '#0F172A', fontSize: 13 }}>
            {row.party || '-'}
          </span>
        );
      },
    },
    {
      title: 'Nội dung và Cảnh báo',
      key: 'summary',
      render: (_: any, row: AlertPrefillAffectedItem) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 13, color: '#1E293B' }}>{row.summary || row.label}</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {row.warningTag && (
              <Tag color={row.severity === 'error' || row.severity === 'blocker' ? 'error' : 'warning'}>
                {row.warningTag}
              </Tag>
            )}
            {row.status && <Tag color="default">{row.status}</Tag>}
          </div>
        </div>
      ),
    },
    ...(hasAmountColumn ? [{
      title: 'Số tiền',
      dataIndex: 'amount',
      key: 'amount',
      width: 130,
      render: (v: number | undefined) => (
        <span style={{ fontSize: 13, color: '#0F172A', whiteSpace: 'nowrap' }}>
          {typeof v === 'number' && v > 0 ? `${v.toLocaleString('vi-VN')} đ` : '-'}
        </span>
      ),
    }] : []),
    {
      title: 'Thao tác',
      key: 'actions',
      width: 100,
      render: (_: any, row: AlertPrefillAffectedItem) => (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button
            icon={<EyeOutlined />}
            onClick={(e: any) => {
              e?.stopPropagation?.();
              setViewingItem(row);
            }}
          >
            Xem
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <Modal
        open={open}
        title={stepCount > 1 ? `Bước ${stepCount} - ${displayTitle}` : displayTitle}
        width={affectedItems.length > 0 ? 1180 : 920}
        onCancel={onClose}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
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
                disabled={loading || !prefill || (!isNavOnly && requiresEvidence && !hasValidEvidence) || (!isNavOnly && Boolean(buyerFieldWarning))}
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
                description="Hệ thống đã rà soát lại dữ liệu thực tế và chuyển sang bước tiếp theo."
              />
            )}

            <Alert
              type={prefill.alert.severity === 'error' || prefill.alert.severity === 'blocker' ? 'error' : prefill.alert.severity === 'info' ? 'info' : 'warning'}
              showIcon
              message={prefill.alert.title}
              description={prefill.hint || prefill.alert.message}
            />

            {guide && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <SafetyCertificateOutlined style={{ color: requiresEvidence ? '#B91C1C' : '#0F766E' }} />
                  <Tag color={requiresEvidence ? 'error' : 'success'}>
                    {requiresEvidence ? 'Bắt buộc có bằng chứng đối chiếu theo luật VN' : 'Không cần tệp bằng chứng · Cập nhật trực tiếp'}
                  </Tag>
                  <span style={{ fontSize: 12.5, color: '#475569' }}>
                    Căn cứ: {guide.legalBasis}
                  </span>
                </div>
                {guide.steps.length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(guide.steps.length, 3)}, minmax(0, 1fr))`, gap: 10 }}>
                    {guide.steps.map((st) => (
                      <div key={st.step} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span style={{ fontSize: 13, color: '#0F766E' }}>
                          Bước {st.step}: {st.title}
                        </span>
                        <span style={{ fontSize: 12.5, color: '#475569', lineHeight: 1.45 }}>
                          {st.detail}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {guide.requiredDocuments.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: 12.5, color: '#64748B' }}>Hồ sơ cần chuẩn bị:</span>
                    {guide.requiredDocuments.map((doc, idx) => (
                      <Tag key={idx} color="processing">{doc}</Tag>
                    ))}
                  </div>
                )}
              </div>
            )}

            {affectedItems.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Button onClick={toggleSelectAllFiltered}>
                      {allFilteredChecked ? `Bỏ chọn tất cả (${filteredItems.length})` : `Chọn tất cả (${filteredItems.length})`}
                    </Button>
                    <Tag color={checkedItemIds.length > 0 ? 'processing' : 'default'}>
                      Đã chọn {checkedItemIds.length} / {totalAffectedCount} mục chưa xử lý
                    </Tag>
                    {totalAffectedCount > affectedItems.length && (
                      <Tag color="warning">Đang nạp {affectedItems.length} mục mới nhất · Xử lý xong hệ thống tự nạp tiếp</Tag>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Input
                      prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
                      placeholder="Tìm mã chứng từ, khách hàng, nội dung..."
                      value={itemSearch}
                      onChange={(e) => { setItemSearch(e.target.value); setTablePage(1); }}
                      style={{ width: 300 }}
                      allowClear
                    />
                    <Select
                      value={tablePageSize}
                      style={{ width: 132 }}
                      onChange={(val: number) => { setTablePageSize(Number(val || 20)); setTablePage(1); }}
                      options={[10, 20, 50, 100, 200, 500].map((n) => ({ value: n, label: `${n} / trang` }))}
                    />
                  </div>
                </div>

                <div className="transparent-table-card">
                  <KTable
                    rowKey="id"
                    dataSource={pagedItems}
                    columns={tableColumns}
                    pagination={false}
                    rowSelection={{
                      selectedRowKeys: checkedItemIds,
                      onChange: (keys) => {
                        const pageIds = new Set(pagedItems.map((p) => p.id));
                        const keptOutsidePage = checkedItemIds.filter((id) => !pageIds.has(id));
                        setCheckedItemIds(Array.from(new Set([...keptOutsidePage, ...keys.map(String)])));
                      },
                    }}
                    locale={{ emptyText: 'Không có mục nào khớp từ khóa tìm kiếm.' }}
                  />
                </div>

                {totalPages > 1 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12.5, color: '#64748B' }}>
                    <span>
                      Hiển thị {(safePage - 1) * tablePageSize + 1} - {Math.min(safePage * tablePageSize, filteredItems.length)} / {filteredItems.length} mục (Trang {safePage} / {totalPages})
                    </span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <Button disabled={safePage <= 1} onClick={() => setTablePage((p) => Math.max(1, p - 1))}>Trang trước</Button>
                      <Button disabled={safePage >= totalPages} onClick={() => setTablePage((p) => Math.min(totalPages, p + 1))}>Trang sau</Button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {requiresEvidence && !isNavOnly && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 13.5, color: '#0F766E' }}>
                  Bằng chứng đối chiếu bắt buộc (tải tệp gốc hoặc chọn chứng từ có sẵn trong hệ thống)
                </div>

                {!hasValidEvidence && (
                  <Alert
                    type="error"
                    showIcon
                    message="Chưa có bằng chứng đối chiếu"
                    description="Hãy tải lên ít nhất 1 tệp bằng chứng (Hóa đơn đầu vào XML/PDF, Sao kê ngân hàng, Ủy nhiệm chi, Hợp đồng, Bảng kê 01/TNDN...) hoặc chọn chứng từ gốc có sẵn bên dưới để được phép ghi nhận."
                  />
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ fontSize: 13, color: '#334155' }}>Tải tệp bằng chứng từ máy tính</span>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <input
                        ref={evidenceFileInputRef}
                        type="file"
                        multiple
                        accept=".pdf,.xml,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv,.docx,.doc,.txt"
                        style={{ display: 'none' }}
                        onChange={(e) => void handleUploadEvidenceFiles(e)}
                      />
                      <Button
                        icon={<UploadOutlined />}
                        loading={uploadingEvidence}
                        onClick={() => evidenceFileInputRef.current?.click()}
                      >
                        Tải tệp bằng chứng
                      </Button>
                      <span style={{ fontSize: 12, color: '#64748B' }}>
                        PDF, XML, PNG, JPG, Excel, Word (tối đa 10 MB)
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ fontSize: 13, color: '#334155' }}>Hoặc chọn chứng từ gốc đã có trong hệ thống</span>
                    <Select
                      allowClear
                      showSearch
                      optionFilterProp="label"
                      value={linkedEvidenceId || undefined}
                      placeholder={existingEvidenceOptions.length > 0 ? 'Chọn hóa đơn đầu vào / sao kê / chứng từ khớp' : 'Chưa có chứng từ gốc sẵn, hãy tải tệp bên trái'}
                      options={existingEvidenceOptions}
                      onChange={(val: string) => setLinkedEvidenceId(val || '')}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ fontSize: 13, color: '#334155' }}>Số chứng từ gốc đối chiếu</span>
                    <Input
                      value={evidenceDocumentNumber}
                      placeholder="Ví dụ: Số hóa đơn đầu vào, Số hợp đồng, Mã UNC..."
                      onChange={(e) => setEvidenceDocumentNumber(e.target.value)}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ fontSize: 13, color: '#334155' }}>Ghi chú kiểm tra bằng chứng</span>
                    <Input
                      value={evidenceNote}
                      placeholder="Ghi chú ngắn gọn kết quả đối chiếu chứng từ gốc"
                      onChange={(e) => setEvidenceNote(e.target.value)}
                    />
                  </div>
                </div>

                {uploadedAttachments.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {uploadedAttachments.map((att) => (
                      <div
                        key={att.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '6px 10px',
                          borderRadius: 6,
                          border: '1px solid #CBD5E1',
                          background: '#FFFFFF',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <PaperClipOutlined style={{ color: '#0F766E' }} />
                          <span style={{ fontSize: 13, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {att.fileName}
                          </span>
                          <Tag color="success">{formatFileSize(att.fileSize)}</Tag>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <Button
                            icon={<DeleteOutlined />}
                            danger
                            aria-label={`Xóa tệp ${att.fileName}`}
                            onClick={() => void handleRemoveEvidence(att.id)}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {buyerFieldWarning && (
              <Alert
                type="error"
                showIcon
                message={`Cảnh báo đỏ: Không được dùng tên ví điện tử hoặc trung gian thanh toán ("${buyerFieldWarning}") làm khách hàng`}
                description='Vui lòng đổi thành "Bán cho người tiêu dùng" hoặc nhập đúng tên khách hàng thực tế.'
              />
            )}

            <Form form={form} layout="vertical" onFinish={handleSubmit}>
              {prefill.fields.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  {prefill.fields.map((field) => (
                    <Form.Item
                      key={field.name}
                      name={field.name}
                      label={field.label}
                      rules={field.required ? [{ required: true, message: `Vui lòng nhập ${field.label.toLowerCase()}` }] : undefined}
                      style={field.span === 2 ? { gridColumn: '1 / -1', marginBottom: 0 } : { marginBottom: 0 }}
                    >
                      {renderFieldControl(field)}
                    </Form.Item>
                  ))}
                </div>
              )}
            </Form>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(viewingItem)}
        title={viewingItem ? `Chi tiết và bằng chứng: ${viewingItem.code || viewingItem.label}` : 'Chi tiết chứng từ'}
        width={760}
        onCancel={() => setViewingItem(null)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
            <div>
              {viewingItem?.entityType && viewingItem?.entityId && ['tax_hub_einvoice', 'cash_transaction', 'bank_transaction', 'finance_document'].includes(viewingItem.entityType) && (
                <Button
                  icon={<LinkOutlined />}
                  onClick={() => setInspectLinkTarget({
                    entityType: viewingItem.entityType!,
                    entityId: viewingItem.entityId!,
                    title: `Liên kết chứng từ ${viewingItem.code || viewingItem.label}`,
                  })}
                >
                  Xem chuỗi chứng từ liên kết
                </Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {viewingItem && prefill && prefill.fields.length > 0 && (
                <Button
                  icon={<FileTextOutlined />}
                  onClick={() => handleLoadItemIntoForm(viewingItem)}
                >
                  Đưa xuống biểu mẫu sửa
                </Button>
              )}
              <Button type="primary" style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setViewingItem(null)}>
                Đóng
              </Button>
            </div>
          </div>
        }
      >
        {viewingItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {viewingItem.warningTag && (
              <Alert
                type={viewingItem.severity === 'error' || viewingItem.severity === 'blocker' ? 'error' : 'warning'}
                showIcon
                message={viewingItem.warningTag}
                description={viewingItem.summary || viewingItem.label}
              />
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {(viewingItem.details || []).map((d, idx) => (
                <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 12, color: '#64748B' }}>{d.label}</span>
                  <span style={{ fontSize: 13.5, color: '#0F172A', wordBreak: 'break-word' }}>{d.value || '-'}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      <DocumentLinkInspectorModal
        open={Boolean(inspectLinkTarget)}
        entityType={inspectLinkTarget?.entityType || ''}
        entityId={inspectLinkTarget?.entityId || ''}
        title={inspectLinkTarget?.title}
        onClose={() => setInspectLinkTarget(null)}
      />
    </>
  );
};
