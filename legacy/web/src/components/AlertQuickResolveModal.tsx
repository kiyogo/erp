import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  DeleteOutlined,
  ExportOutlined,
  EyeOutlined,
  FormOutlined,
  LinkOutlined,
  PaperClipOutlined,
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

const SHARED_BULK_DIALOG_KINDS = new Set([
  'assign_shop_source',
  'fix_einvoice_buyer_name',
  'fix_sales_doc_buyer',
  'fix_cash_intermediary_buyer',
  'fix_cross_doc_buyer_mismatch',
  'fix_crm_intermediary_customer',
  'reset_shop_buyer_default',
  'approve_cash_vouchers',
  'cancel_duplicate_vouchers',
  'update_employee_dept',
  'update_inactive_user',
  'approve_pending_documents',
  'update_shop_item',
  'fix_einvoice_draft_item',
  'fix_einvoice_vat_math',
  'fix_einvoice_future_date',
  'fix_gl_entry_date',
  'update_digital_cert',
  'update_asset_useful_life',
]);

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
    reader.onerror = () => reject(new Error('Không đọc được tệp.'));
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

function formatDateVnDisplay(iso?: string): string {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s || '';
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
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
  const [watchedFormValues, setWatchedFormValues] = useState<Record<string, any>>({});
  const [activeAlertId, setActiveAlertId] = useState<string>('');
  const [viewingItem, setViewingItem] = useState<AlertPrefillAffectedItem | null>(null);
  const [inspectLinkTarget, setInspectLinkTarget] = useState<{ entityType: string; entityId: string; title: string } | null>(null);

  // On-demand action popup dialog state (opens ONLY when clicking Save/Process or row action)
  const [actionDialogOpen, setActionDialogOpen] = useState(false);
  const [actionQueue, setActionQueue] = useState<AlertPrefillAffectedItem[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(0);

  // Per-dialog evidence state (reset on every new item in queue)
  const [uploadedAttachments, setUploadedAttachments] = useState<AlertEvidenceAttachmentRecord[]>([]);
  const [linkedEvidenceId, setLinkedEvidenceId] = useState<string>('');
  const [evidenceDocumentNumber, setEvidenceDocumentNumber] = useState<string>('');
  const [evidenceNote, setEvidenceNote] = useState<string>('');
  const [buyerFieldWarning, setBuyerFieldWarning] = useState<string>('');

  const resetEvidenceState = () => {
    setUploadedAttachments([]);
    setLinkedEvidenceId('');
    setEvidenceDocumentNumber('');
    setEvidenceNote('');
  };

  const loadFormValues = (vals: Record<string, any>) => {
    const clean = vals || {};
    setMetaValues(clean);
    setWatchedFormValues(clean);
    const candidateBuyer = String(clean.partnerName || clean.buyerName || clean.counterparty || '');
    setBuyerFieldWarning(isIntermediaryClient(candidateBuyer) ? candidateBuyer : '');
    form.resetFields();
    form.setFieldsValue(clean);
  };

  const hydratePrefill = (data: AlertPrefillResponse) => {
    setPrefill(data);
    setActiveAlertId(data.alert.id);
    setItemSearch('');
    setTablePage(1);
    setViewingItem(null);
    setActionDialogOpen(false);
    setActionQueue([]);
    setQueueIndex(0);
    resetEvidenceState();
    const firstItem = data.affectedItems?.[0];
    setCheckedItemIds(firstItem?.id ? [firstItem.id] : []);
    loadFormValues(data.initialValues || {});
  };

  const loadPrefillById = async (targetAlertId: string, aliveCheck?: () => boolean) => {
    setLoading(true);
    try {
      const res = await alertsApi.getPrefill(targetAlertId);
      if (aliveCheck && !aliveCheck()) return;
      hydratePrefill(res.data);
    } catch (err: any) {
      if (aliveCheck && !aliveCheck()) return;
      message.error(err?.response?.data?.message || 'Không tải được dữ liệu xử lý.');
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
      setWatchedFormValues({});
      setActiveAlertId('');
      setViewingItem(null);
      setActionDialogOpen(false);
      setActionQueue([]);
      setQueueIndex(0);
      resetEvidenceState();
      setBuyerFieldWarning('');
      return;
    }
    let alive = true;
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
          message.error(err?.response?.data?.message || 'Cảnh báo này đã được xử lý xong.');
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
  const isNavOnly = prefill?.dialogKind === 'navigate_generic_issued' || prefill?.dialogKind === 'navigate_intermediary_issued';
  const isSharedBulk = prefill?.resolveMode === 'bulk_shared' || SHARED_BULK_DIALOG_KINDS.has(prefill?.dialogKind || '');
  const hasListMode = affectedItems.length > 0;
  const currentQueueItem = !isSharedBulk && actionQueue[queueIndex] ? actionQueue[queueIndex] : null;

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

  const openActionDialogForItems = (itemsToProcess: AlertPrefillAffectedItem[]) => {
    if (!prefill) return;
    if (isNavOnly) {
      openRouteTarget(prefill.route || '/admin/finance/e-invoice/list?status=intermediary_buyer');
      return;
    }
    if (itemsToProcess.length === 0) {
      message.warning('Vui lòng chọn ít nhất 1 mục trong danh sách.');
      return;
    }
    resetEvidenceState();
    setActionQueue(itemsToProcess);
    setQueueIndex(0);
    if (isSharedBulk) {
      loadFormValues(prefill.initialValues || itemsToProcess[0]?.values || {});
    } else {
      loadFormValues(itemsToProcess[0]?.values || prefill.initialValues || {});
    }
    setViewingItem(null);
    setActionDialogOpen(true);
  };

  const handleOpenActionFromList = () => {
    if (!prefill) return;
    if (isNavOnly) {
      openRouteTarget(prefill.route || '/admin/finance/e-invoice/list?status=intermediary_buyer');
      return;
    }
    const idSet = new Set(checkedItemIds);
    const orderedSelected = affectedItems.filter((it) => idSet.has(it.id));
    openActionDialogForItems(orderedSelected);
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
        message.success(`Đã tải lên ${added.length} tệp.`);
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Tải tệp thất bại.');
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
    setActionDialogOpen(false);
    onClose();
    if (onOpenRoute) {
      onOpenRoute(targetRoute);
    } else {
      navigate(targetRoute);
    }
  };

  useEffect(() => {
    if (!form || typeof (form as any).subscribe !== 'function') return;
    return (form as any).subscribe(() => {
      try {
        setWatchedFormValues({ ...(form.getFieldsValue() || {}) });
      } catch {}
    });
  }, [form]);

  useEffect(() => {
    if (!open || !prefill) return;
    if (actionDialogOpen) {
      const targetVals = isSharedBulk
        ? (prefill.initialValues || actionQueue[0]?.values || {})
        : (actionQueue[queueIndex]?.values || prefill.initialValues || {});
      form.resetFields();
      form.setFieldsValue(targetVals);
      setMetaValues(targetVals);
      setWatchedFormValues(targetVals);
      const candidateBuyer = String(targetVals.partnerName || targetVals.buyerName || targetVals.counterparty || '');
      setBuyerFieldWarning(isIntermediaryClient(candidateBuyer) ? candidateBuyer : '');
    }
  }, [open, actionDialogOpen, queueIndex, activeAlertId]);

  const hasValidEvidence = !requiresEvidence || uploadedAttachments.length > 0 || Boolean(linkedEvidenceId);

  const handleSkipCurrentItem = () => {
    if (isSharedBulk) return;
    const nextIdx = queueIndex + 1;
    if (nextIdx < actionQueue.length) {
      resetEvidenceState();
      setQueueIndex(nextIdx);
      loadFormValues(actionQueue[nextIdx]?.values || prefill?.initialValues || {});
    } else {
      setActionDialogOpen(false);
    }
  };

  const handleSubmit = async (formVals: Record<string, any>) => {
    const resolvedId = activeAlertId || prefill?.alert?.id || alert?.id;
    if (!resolvedId || !prefill) return;
    if (isNavOnly) {
      openRouteTarget(prefill.route || '/admin/finance/e-invoice/list?status=intermediary_buyer');
      return;
    }
    if (requiresEvidence && !hasValidEvidence) {
      message.error('Cần tải tệp hóa đơn hoặc chọn hóa đơn đã lưu trước khi lưu.');
      return;
    }

    let effectiveSelectedIds: string[] = [];
    if (hasListMode) {
      if (isSharedBulk) {
        effectiveSelectedIds = actionQueue.map((it) => it.id);
      } else if (currentQueueItem) {
        effectiveSelectedIds = [currentQueueItem.id];
      }
      if (effectiveSelectedIds.length === 0) {
        message.error('Vui lòng chọn ít nhất 1 mục cần xử lý.');
        return;
      }
    }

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
      const doneMsg = data?.message || 'Đã lưu thành công.';
      message.success(doneMsg);
      void dataService.refreshNotifications();
      emitLocalDomainInvalidation(['alerts', 'contracts', 'hr', 'einvoices', 'cash', 'bank', 'sales', 'purchasing', 'overviews']);
      onResolved();

      // Per-item queue: advance seamlessly to the next selected item
      if (hasListMode && !isSharedBulk && currentQueueItem) {
        const doneId = currentQueueItem.id;
        const remainingAffected = affectedItems.filter((it) => it.id !== doneId);
        setPrefill((prev) => prev ? {
          ...prev,
          affectedItems: remainingAffected,
          totalAffectedCount: Math.max(0, (prev.totalAffectedCount ?? prev.affectedItems.length) - 1),
        } : prev);
        setCheckedItemIds((prev) => prev.filter((id) => id !== doneId));

        const nextIdx = queueIndex + 1;
        if (nextIdx < actionQueue.length) {
          resetEvidenceState();
          setQueueIndex(nextIdx);
          loadFormValues(actionQueue[nextIdx]?.values || prefill.initialValues || {});
          return;
        }
        // Finished the entire selected queue
        setActionDialogOpen(false);
        setActionQueue([]);
        setQueueIndex(0);
        resetEvidenceState();
        if (remainingAffected.length === 0) {
          onClose();
        }
        return;
      }

      // Shared bulk action or no-list single form
      setActionDialogOpen(false);
      setActionQueue([]);
      setQueueIndex(0);
      resetEvidenceState();

      if (hasListMode && isSharedBulk) {
        const doneSet = new Set(effectiveSelectedIds);
        const remainingAffected = affectedItems.filter((it) => !doneSet.has(it.id));
        if (remainingAffected.length > 0) {
          setPrefill((prev) => prev ? {
            ...prev,
            affectedItems: remainingAffected,
            totalAffectedCount: Math.max(0, (prev.totalAffectedCount ?? prev.affectedItems.length) - effectiveSelectedIds.length),
          } : prev);
          setCheckedItemIds([]);
          return;
        }
      }

      onClose();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu xử lý.');
    } finally {
      setSaving(false);
    }
  };

  // Show only the fields that are actually needed right now
  const visibleFields = useMemo(() => {
    const fields = prefill?.fields || [];
    const kind = prefill?.dialogKind || '';
    return fields.filter((field) => {
      if (kind === 'fix_sales_doc_buyer' && field.name === 'partnerName') {
        const mode = watchedFormValues.actionMode ?? metaValues.actionMode;
        if (mode === 'cancel_duplicate') return false;
      }
      if (kind === 'create_cash_voucher' && field.name === 'bankAccountId') {
        const pm = watchedFormValues.paymentMethod ?? metaValues.paymentMethod;
        if (pm === 'Tiền mặt') return false;
      }
      return true;
    });
  }, [prefill?.fields, prefill?.dialogKind, watchedFormValues, metaValues]);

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
          placeholder={field.placeholder || 'Chọn đơn vị'}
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

  const renderFormAndEvidenceBody = () => {
    if (!prefill) return null;
    const hasSavedEvidenceChoices = existingEvidenceOptions.length > 0;
    const isPurchaseInvoiceMode = prefill.dialogKind === 'create_purchase_order' || prefill.dialogKind === 'create_or_post_input_invoice';
    const actionGuideText = prefill.actionHint || prefill.hint || prefill.alert.message;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {currentQueueItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, lineHeight: 1.5 }}>
            <div style={{ fontSize: 13.5, color: '#0F172A' }}>
              Đang xử lý: {(currentQueueItem.docLines && currentQueueItem.docLines.length > 0 ? currentQueueItem.docLines.join(' và ') : (currentQueueItem.code || currentQueueItem.label))}
              {currentQueueItem.date ? ` (ngày ${formatDateVnDisplay(currentQueueItem.date)})` : ''}
              {typeof currentQueueItem.amount === 'number' && currentQueueItem.amount > 0
                ? `, số tiền ${currentQueueItem.amount.toLocaleString('vi-VN')} đ`
                : ''}
            </div>
            {currentQueueItem.summary && (
              <div style={{ fontSize: 13, color: '#475569' }}>
                Nội dung gốc: {currentQueueItem.summary}
              </div>
            )}
            {currentQueueItem.issueText && (
              <div style={{ fontSize: 13, color: currentQueueItem.severity === 'error' || currentQueueItem.severity === 'blocker' ? '#B91C1C' : '#B45309' }}>
                Vấn đề: {currentQueueItem.issueText}
              </div>
            )}
            {actionGuideText && (
              <div style={{ fontSize: 13, color: '#0F766E' }}>
                Hướng dẫn: {actionGuideText}
              </div>
            )}
          </div>
        )}

        {hasListMode && isSharedBulk && actionQueue.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, lineHeight: 1.5 }}>
            <div style={{ fontSize: 13.5, color: '#0F172A' }}>
              Đang áp dụng cho {actionQueue.length} mục đã chọn:
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingLeft: 10 }}>
              {actionQueue.slice(0, 3).map((it) => (
                <div key={it.id} style={{ fontSize: 12.5, color: '#475569' }}>
                  - {(it.docLines && it.docLines.length > 0 ? it.docLines.join(' / ') : (it.code || it.label))}
                  {typeof it.amount === 'number' && it.amount > 0 ? ` (${it.amount.toLocaleString('vi-VN')} đ)` : ''}
                  {it.summary ? `: ${it.summary}` : ''}
                </div>
              ))}
              {actionQueue.length > 3 && (
                <div style={{ fontSize: 12.5, color: '#64748B' }}>
                  ... và {actionQueue.length - 3} mục khác.
                </div>
              )}
            </div>
            {actionGuideText && (
              <div style={{ fontSize: 13, color: '#0F766E' }}>
                Khi bấm Lưu: {actionGuideText}
              </div>
            )}
          </div>
        )}

        {!hasListMode && (prefill.problemSummary || prefill.actionHint || prefill.hint || prefill.alert.message) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, lineHeight: 1.5 }}>
            {(prefill.problemSummary || prefill.alert.message) && (
              <div style={{ fontSize: 13.5, color: '#0F172A' }}>
                Vấn đề: {prefill.problemSummary || prefill.alert.message}
              </div>
            )}
            {(prefill.actionHint || prefill.hint) && (prefill.actionHint || prefill.hint) !== (prefill.problemSummary || prefill.alert.message) && (
              <div style={{ fontSize: 13, color: '#0F766E' }}>
                Cách làm: {prefill.actionHint || prefill.hint}
              </div>
            )}
          </div>
        )}

        {requiresEvidence && !isNavOnly && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 13, color: '#0F172A', lineHeight: 1.45 }}>
              {isPurchaseInvoiceMode
                ? 'Đính kèm hóa đơn mua hàng từ người bán (bắt buộc vì sao kê chuyển tiền chỉ chứng minh đã chuyển tiền, chưa thay thế được hóa đơn mua hàng):'
                : 'Đính kèm tệp chứng từ gốc (PDF, XML hoặc ảnh chụp) hoặc chọn chứng từ đã lưu trên hệ thống:'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, gridColumn: hasSavedEvidenceChoices ? undefined : '1 / -1' }}>
                <span style={{ fontSize: 13, color: '#334155' }}>Tải ảnh hoặc file hóa đơn từ máy</span>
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
                    Chọn tệp tải lên
                  </Button>
                  <span style={{ fontSize: 12, color: '#64748B' }}>
                    PDF, XML, ảnh, Excel (tối đa 10 MB)
                  </span>
                </div>
              </div>

              {hasSavedEvidenceChoices && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: 13, color: '#334155' }}>Hoặc chọn hóa đơn đã lưu sẵn</span>
                  <Select
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    value={linkedEvidenceId || undefined}
                    placeholder="Chọn hóa đơn đã có trên hệ thống"
                    options={existingEvidenceOptions}
                    onChange={(val: string) => setLinkedEvidenceId(val || '')}
                  />
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 13, color: '#334155' }}>Số hóa đơn</span>
                <Input
                  value={evidenceDocumentNumber}
                  placeholder="Nhập số hóa đơn trên giấy hoặc PDF (nếu có)"
                  onChange={(e) => setEvidenceDocumentNumber(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 13, color: '#334155' }}>Ghi chú thêm</span>
                <Input
                  value={evidenceNote}
                  placeholder="Ghi chú ngắn gọn để dễ nhớ về sau"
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
                      border: '1px solid #E2E8F0',
                      background: '#FFFFFF',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <PaperClipOutlined style={{ color: '#0F766E' }} />
                      <span style={{ fontSize: 13, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {att.fileName}
                      </span>
                      <span style={{ fontSize: 12, color: '#64748B' }}>{formatFileSize(att.fileSize)}</span>
                    </div>
                    <Button
                      icon={<DeleteOutlined />}
                      danger
                      aria-label={`Xóa tệp ${att.fileName}`}
                      onClick={() => void handleRemoveEvidence(att.id)}
                    />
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
            message={`Không dùng tên ví thanh toán ("${buyerFieldWarning}") làm khách hàng`}
            description='Đổi thành "Bán cho người tiêu dùng" hoặc tên khách hàng thật.'
          />
        )}

        <Form
          form={form}
          layout="vertical"
          onFinish={handleSubmit}
        >
          {visibleFields.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              {visibleFields.map((field) => (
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
    );
  };

  const targetRoute = prefill?.route || alert?.actionPayload?.route || '';
  const displayTitle = prefill?.dialogTitle || alert?.title || 'Xử lý cảnh báo';
  const selectedCount = checkedItemIds.length;

  const listPrimaryLabel = isNavOnly
    ? (prefill?.submitLabel || 'Mở danh sách')
    : selectedCount > 1
      ? (isSharedBulk ? `Tiếp tục (${selectedCount} mục)` : `Xử lý lần lượt (${selectedCount} mục)`)
      : (prefill?.submitLabel || 'Xử lý');

  const actionDialogTitle = !isSharedBulk && actionQueue.length > 1
    ? `${displayTitle} (Mục ${queueIndex + 1} / ${actionQueue.length})`
    : displayTitle;

  const actionSubmitLabel = !isSharedBulk && actionQueue.length > 1
    ? (queueIndex + 1 < actionQueue.length
        ? `Lưu mục ${queueIndex + 1}/${actionQueue.length} và tiếp`
        : `Lưu mục cuối (${actionQueue.length}/${actionQueue.length})`)
    : isSharedBulk && actionQueue.length > 1
      ? `${prefill?.submitLabel || 'Lưu'} (${actionQueue.length} mục)`
      : (prefill?.submitLabel || 'Lưu');

  const hideSeparatePartyColumn = prefill?.dialogKind === 'fix_cross_doc_buyer_mismatch';
  const showPartyColumn = !hideSeparatePartyColumn && affectedItems.some((it) => Boolean(String(it.party || '').trim()));

  const tableColumns = [
    {
      title: 'Chứng từ và ngày',
      key: 'code',
      width: 245,
      render: (_: any, row: AlertPrefillAffectedItem) => {
        const lines = Array.isArray(row.docLines) && row.docLines.length > 0
          ? row.docLines
          : [row.code || row.id];
        const dateVn = formatDateVnDisplay(row.date);
        const subMeta = [dateVn, row.evidenceSummary].filter(Boolean).join(', ');
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, whiteSpace: 'normal', overflowWrap: 'break-word', wordBreak: 'normal' }}>
            {lines.map((line, idx) => (
              <span
                key={idx}
                style={{
                  color: idx === 0 ? '#009688' : '#334155',
                  fontSize: 13,
                  lineHeight: 1.4,
                }}
              >
                {line}
              </span>
            ))}
            {subMeta && (
              <span style={{ fontSize: 12, color: '#64748B', lineHeight: 1.35 }}>
                {subMeta}
              </span>
            )}
          </div>
        );
      },
    },
    ...(showPartyColumn ? [{
      title: 'Khách hàng / Đối tượng',
      key: 'party',
      width: 175,
      render: (_: any, row: AlertPrefillAffectedItem) => {
        const badInter = isIntermediaryClient(row.party || '');
        const isUnset = !row.party || row.party === 'Chưa ghi tên người bán' || row.party === 'Đối tác nhận tiền';
        return (
          <span style={{ color: badInter ? '#B91C1C' : isUnset ? '#64748B' : '#0F172A', fontSize: 13, lineHeight: 1.4, whiteSpace: 'normal', overflowWrap: 'break-word', wordBreak: 'normal' }}>
            {row.party && row.party !== 'Đối tác nhận tiền' ? row.party : 'Chưa ghi tên'}
          </span>
        );
      },
    }] : []),
    {
      title: 'Chi tiết và cần xử lý',
      key: 'summary',
      render: (_: any, row: AlertPrefillAffectedItem) => {
        const issue = String(row.issueText || row.warningTag || '').trim();
        const fix = String(row.fixPreview || '').trim();
        const isRed = row.severity === 'error' || row.severity === 'blocker';
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 320, whiteSpace: 'normal', overflowWrap: 'break-word', wordBreak: 'normal', lineHeight: 1.45 }}>
            {row.summary && (
              <span style={{ fontSize: 13.5, color: '#0F172A' }}>{row.summary}</span>
            )}
            {issue && issue !== row.summary && (
              <span style={{ fontSize: 12.5, color: isRed ? '#B91C1C' : '#B45309' }}>
                {issue}
              </span>
            )}
            {fix && (
              <span style={{ fontSize: 12.5, color: '#0F766E' }}>
                {fix}
              </span>
            )}
          </div>
        );
      },
    },
    ...(hasAmountColumn ? [{
      title: 'Số tiền',
      dataIndex: 'amount',
      key: 'amount',
      width: 118,
      render: (v: number | undefined) => (
        <span style={{ fontSize: 13, color: '#0F172A', whiteSpace: 'nowrap' }}>
          {typeof v === 'number' && v > 0 ? `${v.toLocaleString('vi-VN')} đ` : '-'}
        </span>
      ),
    }] : []),
    {
      title: 'Thao tác',
      key: 'actions',
      width: 168,
      render: (_: any, row: AlertPrefillAffectedItem) => (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, whiteSpace: 'nowrap' }}>
          <Button
            icon={<EyeOutlined />}
            onClick={(e: any) => {
              e?.stopPropagation?.();
              setViewingItem(row);
            }}
          >
            Xem
          </Button>
          {!isNavOnly && (
            <Button
              type="primary"
              icon={<FormOutlined />}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={(e: any) => {
                e?.stopPropagation?.();
                openActionDialogForItems([row]);
              }}
            >
              Xử lý
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      {/* Modal 1: Clean List Modal (stays open underneath when Step 2 Action Dialog opens on top) */}
      <Modal
        open={open}
        title={displayTitle}
        width={hasListMode ? 1180 : 780}
        autoCloseAfterSubmit={false}
        onCancel={onClose}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {targetRoute && (
                <Button icon={<ExportOutlined />} onClick={() => openRouteTarget(targetRoute)}>
                  Mở trang chi tiết
                </Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={onClose} disabled={saving}>
                Hủy
              </Button>
              {hasListMode ? (
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  disabled={loading || !prefill || (!isNavOnly && selectedCount === 0)}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  onClick={handleOpenActionFromList}
                >
                  {listPrimaryLabel}
                </Button>
              ) : (
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={saving}
                  disabled={loading || !prefill || (!isNavOnly && Boolean(buyerFieldWarning))}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  onClick={() => void form.submit()}
                >
                  {prefill?.submitLabel || 'Lưu'}
                </Button>
              )}
            </div>
          </div>
        }
      >
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '28px 0' }}>
            <Spin />
          </div>
        ) : prefill ? (
          hasListMode ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, lineHeight: 1.5 }}>
                {(prefill.problemSummary || prefill.alert.message) && (
                  <div style={{ fontSize: 13.5, color: '#0F172A' }}>
                    Vấn đề: {prefill.problemSummary || prefill.alert.message}
                  </div>
                )}
                {prefill.howToResolve && (
                  <div style={{ fontSize: 13, color: '#0F766E' }}>
                    Cách làm: {prefill.howToResolve}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Button onClick={toggleSelectAllFiltered}>
                    {allFilteredChecked ? `Bỏ chọn tất cả (${filteredItems.length})` : `Chọn tất cả (${filteredItems.length})`}
                  </Button>
                  <span style={{ fontSize: 13, color: '#475569' }}>
                    Đã chọn {selectedCount} / {totalAffectedCount} mục
                  </span>
                </div>
                <Input
                  prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
                  placeholder="Tìm theo mã, tên khách hàng, nội dung..."
                  value={itemSearch}
                  onChange={(e) => { setItemSearch(e.target.value); setTablePage(1); }}
                  style={{ width: 300 }}
                  allowClear
                />
              </div>

              <div className="transparent-table-card">
                <KTable
                  rowKey="id"
                  dataSource={pagedItems}
                  columns={tableColumns}
                  pagination={false}
                  scroll={{ x: 920 }}
                  enableFloatingActionBar={false}
                  enableExport={false}
                  rowSelection={{
                    selectedRowKeys: checkedItemIds,
                    onChange: (keys) => {
                      const pageIds = new Set(pagedItems.map((p) => p.id));
                      const keptOutsidePage = checkedItemIds.filter((id) => !pageIds.has(id));
                      setCheckedItemIds(Array.from(new Set([...keptOutsidePage, ...keys.map(String)])));
                    },
                  }}
                  locale={{ emptyText: 'Không có mục nào khớp.' }}
                />
              </div>

              {filteredItems.length > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13, color: '#64748B' }}>
                  <span>
                    {(safePage - 1) * tablePageSize + 1} - {Math.min(safePage * tablePageSize, filteredItems.length)} / {filteredItems.length} (Trang {safePage} / {totalPages})
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Button disabled={safePage <= 1} onClick={() => setTablePage((p) => Math.max(1, p - 1))}>Trang trước</Button>
                    <Button disabled={safePage >= totalPages} onClick={() => setTablePage((p) => Math.min(totalPages, p + 1))}>Trang sau</Button>
                    <Select
                      value={tablePageSize}
                      style={{ width: 144 }}
                      onChange={(val: number) => {
                        const next = Number(val);
                        if (!Number.isFinite(next) || next <= 0) return;
                        setTablePageSize(next);
                        setTablePage(1);
                      }}
                      options={[10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].map((n) => ({ value: n, label: `${n} / trang` }))}
                    />
                  </div>
                </div>
              )}
            </div>
          ) : (
            renderFormAndEvidenceBody()
          )
        ) : null}
      </Modal>

      {/* Modal 2: On-demand Action Dialog (stacks on top of Modal 1; steps 1-by-1 for per-item queues) */}
      <Modal
        open={open && actionDialogOpen}
        title={actionDialogTitle}
        width={isSharedBulk ? 660 : 780}
        autoCloseAfterSubmit={false}
        onCancel={() => {
          if (saving) return;
          setActionDialogOpen(false);
          resetEvidenceState();
        }}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Button
                disabled={saving}
                onClick={() => {
                  setActionDialogOpen(false);
                  resetEvidenceState();
                }}
              >
                Quay lại danh sách
              </Button>
              {!isSharedBulk && actionQueue.length > 1 && queueIndex + 1 < actionQueue.length && (
                <Button disabled={saving} onClick={handleSkipCurrentItem}>
                  Bỏ qua mục này
                </Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button
                disabled={saving}
                onClick={() => {
                  setActionDialogOpen(false);
                  resetEvidenceState();
                }}
              >
                Hủy
              </Button>
              <Button
                type="primary"
                icon={<SaveOutlined />}
                loading={saving}
                disabled={Boolean(buyerFieldWarning)}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => void form.submit()}
              >
                {actionSubmitLabel}
              </Button>
            </div>
          </div>
        }
      >
        {renderFormAndEvidenceBody()}
      </Modal>

      {/* Detail preview modal when clicking Xem */}
      <Modal
        open={Boolean(viewingItem)}
        title={viewingItem ? `Chi tiết: ${viewingItem.code || viewingItem.label}` : 'Chi tiết'}
        width={720}
        autoCloseAfterSubmit={false}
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
                    title: `Liên kết ${viewingItem.code || viewingItem.label}`,
                  })}
                >
                  Xem chứng từ liên kết
                </Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {viewingItem && !isNavOnly && (
                <Button
                  type="primary"
                  icon={<FormOutlined />}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  onClick={() => openActionDialogForItems([viewingItem])}
                >
                  Xử lý mục này
                </Button>
              )}
              <Button onClick={() => setViewingItem(null)}>
                Đóng
              </Button>
            </div>
          </div>
        }
      >
        {viewingItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {(viewingItem.issueText || viewingItem.warningTag || viewingItem.fixPreview) && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, lineHeight: 1.5 }}>
                {(viewingItem.issueText || viewingItem.warningTag) && (
                  <div style={{ fontSize: 13.5, color: viewingItem.severity === 'error' || viewingItem.severity === 'blocker' ? '#B91C1C' : '#B45309' }}>
                    Vấn đề phát hiện: {viewingItem.issueText || viewingItem.warningTag}
                  </div>
                )}
                {viewingItem.fixPreview && (
                  <div style={{ fontSize: 13, color: '#0F766E' }}>
                    Hướng xử lý: {viewingItem.fixPreview}
                  </div>
                )}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              {(viewingItem.details || []).map((d, idx) => (
                <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={{ fontSize: 12, color: '#64748B' }}>{d.label}</span>
                  <span style={{ fontSize: 13.5, color: '#0F172A', lineHeight: 1.45, overflowWrap: 'break-word', wordBreak: 'normal' }}>{d.value || '-'}</span>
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
