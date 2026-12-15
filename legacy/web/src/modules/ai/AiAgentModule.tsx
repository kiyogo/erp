import { HrWorkspace } from './HrWorkspace';
import { hrIntent, type HrPage } from '../hr/hrTools';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { publicAsset } from '../../utils/publicAsset';
import { useNavigate } from 'react-router-dom';
import {
  RobotOutlined,
  PlusOutlined,
  SendOutlined,
  DeleteOutlined,
  ReloadOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  LoadingOutlined,
  KeyOutlined,
  ApiOutlined,
  LinkOutlined,
  CopyOutlined,
  PlayCircleOutlined,
  DownOutlined,
  RightOutlined,
  StopOutlined,
  EditOutlined,
  PaperClipOutlined,
  FileTextOutlined,
  CloseOutlined,
  MessageOutlined,
  BankOutlined,
  TeamOutlined,
  BarChartOutlined,
  BulbOutlined,
} from '@ant-design/icons';
import * as XLSX from 'xlsx';
import { Modal, Input, Select, DatePicker, Button, Tag, Alert, Checkbox, message } from '../../custom-ui';
import { useAuth } from '../../context/AuthContext';
import { BrandLogoBadge } from '../../components/BrandLogo';
import { KTable } from '../../components/KTable';
import { EmployeeSelect } from '../hr/EmployeeSelect';
import { DepartmentSelect } from '../finance/FinanceMasterSelects';
import { AiMarkdown } from './AiMarkdown';
import { VicoInteractiveCardDeck, type VicoUiCard } from './VicoInteractiveCardDeck';
import { useOsStore } from '../../os/osStore';
import { ADMIN_OS_APPS, findOsAppForPath } from '../../os/osApps';
import api from '../../api/axios';
import {
  aiAgentApi,
  AiProviderSpec,
  AiProviderConnection,
  AiAgentSession,
  AiAgentMessage,
  AiAgentAttachment,
  AiQuestionPrompt,
  AiToolCallRecord,
  AiMcpToolDescriptor,
  AiMcpApiKey,
  AiAgentMemory,
} from '../../api/endpoints';

type ActiveTab = 'agent' | 'memory' | 'connections' | 'mcp';

function extractQuestionPrompt(msg: AiAgentMessage): AiQuestionPrompt | null {
  if (msg.questionPrompt && msg.questionPrompt.question) return msg.questionPrompt;
  const askTc = Array.isArray(msg.toolCalls)
    ? msg.toolCalls.find((tc) => tc.name === 'ui_ask_user' && tc.status === 'success' && tc.result?.__uiAskUser)
    : null;
  if (!askTc?.result) return null;
  return {
    question: String(askTc.result.question || ''),
    allowMultiple: Boolean(askTc.result.allowMultiple),
    allowCustomInput: askTc.result.allowCustomInput !== false,
    options: Array.isArray(askTc.result.options) ? askTc.result.options : [],
  };
}

const QuestionMenuCard: React.FC<{
  prompt: AiQuestionPrompt;
  disabled: boolean;
  answered: boolean;
  onSelect: (answerText: string) => void;
}> = ({ prompt, disabled, answered, onSelect }) => {
  const [checkedValues, setCheckedValues] = useState<string[]>([]);
  const [customText, setCustomText] = useState('');

  const options = Array.isArray(prompt.options) ? prompt.options : [];
  const isLocked = disabled || answered;

  const toggleValue = (val: string) => {
    setCheckedValues((prev) => (prev.includes(val) ? prev.filter((v) => v !== val) : [...prev, val]));
  };

  const handleSubmitMultiple = () => {
    if (isLocked || checkedValues.length === 0) return;
    onSelect(checkedValues.join(', '));
  };

  const handleSubmitCustom = () => {
    const clean = customText.trim();
    if (isLocked || !clean) return;
    setCustomText('');
    onSelect(clean);
  };

  return (
    <div
      style={{
        border: '1px solid var(--border-color, #CBD5E1)',
        borderLeft: '3px solid #009688',
        borderRadius: 8,
        background: 'var(--bg-surface, #FFFFFF)',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>{prompt.question}</span>
        {answered ? <Tag color="default">Đã chọn</Tag> : null}
      </div>

      {prompt.allowMultiple ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {options.map((opt, idx) => {
            const val = opt.value || opt.label;
            const isChecked = checkedValues.includes(val);
            return (
              <div
                key={opt.id || `${opt.label}-${idx}`}
                role="button"
                tabIndex={isLocked ? -1 : 0}
                onClick={() => { if (!isLocked) toggleValue(val); }}
                onKeyDown={(e) => { if (!isLocked && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggleValue(val); } }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: `1px solid ${isChecked ? '#009688' : 'var(--border-color, #E2E8F0)'}`,
                  background: isChecked ? 'rgba(0, 150, 136, 0.06)' : 'transparent',
                  cursor: isLocked ? 'default' : 'pointer',
                }}
              >
                <span onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex', alignItems: 'center' }}>
                  <Checkbox
                    checked={isChecked}
                    disabled={isLocked}
                    onChange={() => toggleValue(val)}
                  >
                    <span style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>{opt.label}</span>
                  </Checkbox>
                </span>
                {opt.description ? (
                  <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>{opt.description}</span>
                ) : null}
              </div>
            );
          })}
          <div>
            <Button
              type="primary"
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              disabled={isLocked || checkedValues.length === 0}
              onClick={handleSubmitMultiple}
            >
              Gửi lựa chọn
            </Button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {options.some((o) => Boolean(o.description)) ? (
            options.map((opt, idx) => (
              <div
                key={opt.id || `${opt.label}-${idx}`}
                style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
              >
                <Button
                  disabled={isLocked}
                  style={isLocked ? undefined : { borderColor: '#009688', color: '#00695C' }}
                  onClick={() => onSelect(opt.value || opt.label)}
                >
                  {opt.label}
                </Button>
                {opt.description ? (
                  <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>{opt.description}</span>
                ) : null}
              </div>
            ))
          ) : (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {options.map((opt, idx) => (
                <Button
                  key={opt.id || `${opt.label}-${idx}`}
                  disabled={isLocked}
                  style={isLocked ? undefined : { borderColor: '#009688', color: '#00695C' }}
                  onClick={() => onSelect(opt.value || opt.label)}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      {prompt.allowCustomInput !== false && !answered && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Input
            placeholder="Hoặc nhập ý khác..."
            value={customText}
            disabled={isLocked}
            onChange={(e) => setCustomText(e.target.value)}
            onPressEnter={handleSubmitCustom}
            style={{ flex: 1 }}
          />
          <Button
            disabled={isLocked || !customText.trim()}
            onClick={handleSubmitCustom}
          >
            Gửi
          </Button>
        </div>
      )}
    </div>
  );
};

const STABLE_TOOL_LABEL_OVERRIDES: Record<string, string> = {
  finance_eleven_point_audit: 'Đối chiếu 11 nhóm sổ sách của KIYOVN ERP',
  erp_review_workspace: 'Rà soát toàn diện các phân hệ KIYOVN ERP',
};

const resolveToolDisplayLabel = (call: { name?: string; label?: string }) => {
  if (call.name && STABLE_TOOL_LABEL_OVERRIDES[call.name]) {
    return STABLE_TOOL_LABEL_OVERRIDES[call.name];
  }
  const raw = String(call.label || call.name || '');
  return raw
    .replace(/chuẩn\s*MISA/gi, 'của KIYOVN ERP')
    .replace(/theo\s*MISA/gi, 'theo KIYOVN ERP')
    .replace(/giống\s*MISA/gi, 'của KIYOVN ERP')
    .replace(/MISA\s*AMIS/gi, 'KIYOVN ERP');
};

const REVIEW_STATUS_META: Record<string, { color: string; label: string }> = {
  has_findings: { color: 'warning', label: 'Có phát hiện' },
  ok_no_issues: { color: 'success', label: 'Không thấy lỗi' },
  no_activity: { color: 'default', label: 'Không phát sinh' },
  no_data: { color: 'default', label: 'Chưa có dữ liệu' },
  forbidden: { color: 'default', label: 'Thiếu quyền' },
  partial: { color: 'warning', label: 'Kiểm một phần' },
  error: { color: 'error', label: 'Lỗi kết nối' },
};

const WorkspaceReviewCard: React.FC<{
  review: any;
  onOpenRoute: (route: string) => void;
  canCreateAsset?: boolean;
}> = ({ review, onOpenRoute, canCreateAsset = false }) => {
  const [groupOverrides, setGroupOverrides] = useState<Record<string, any>>({});
  const [retryingKey, setRetryingKey] = useState<string | null>(null);
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<string>('');
  const [showUnchecked, setShowUnchecked] = useState(false);
  const [pagedItems, setPagedItems] = useState<any[]>(() => {
    if (Array.isArray(review?.topFindings) && review.topFindings.length > 0) return review.topFindings.slice(0, 5);
    const flat = Array.isArray(review?.groups) ? review.groups.flatMap((g: any) => (Array.isArray(g.findings) ? g.findings : [])) : [];
    return flat.slice(0, 5);
  });
  const [loadingNextPage, setLoadingNextPage] = useState(false);
  const [hasMoreServer, setHasMoreServer] = useState<boolean>(Boolean(review?.summary?.hasMoreFindings));
  const [nextOffset, setNextOffset] = useState<number>(Number(review?.summary?.nextOffset ?? pagedItems.length));
  const [evidenceFinding, setEvidenceFinding] = useState<any | null>(null);
  const [draftFinding, setDraftFinding] = useState<any | null>(null);
  const [draftDiscardConfirmOpen, setDraftDiscardConfirmOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftClass, setDraftClass] = useState('');
  const [draftDate, setDraftDate] = useState('');
  const [draftPrice, setDraftPrice] = useState('');
  const [draftSerial, setDraftSerial] = useState('');
  const [draftVoucherCode, setDraftVoucherCode] = useState('');
  const [draftSourceDocumentId, setDraftSourceDocumentId] = useState('');
  const [draftSupplierName, setDraftSupplierName] = useState('');
  const [draftDepartment, setDraftDepartment] = useState('');
  const [draftDepartmentId, setDraftDepartmentId] = useState('');
  const [draftEmployeeId, setDraftEmployeeId] = useState('');
  const [draftEmployeeName, setDraftEmployeeName] = useState('');
  const [draftSubmitting, setDraftSubmitting] = useState(false);
  const draftSubmitLockRef = useRef(false);
  const draftIdempotencyKeyRef = useRef('');
  const draftInitialRef = useRef({
    name: '',
    assetClass: '',
    date: '',
    price: '',
    serial: '',
    voucherCode: '',
    department: '',
    employeeId: '',
  });

  if (!review || !Array.isArray(review.groups)) return null;
  const groups: any[] = review.groups.map((g: any) => groupOverrides[g.key] || g);
  const allLocalFindings: any[] = groups.flatMap((g) => (Array.isArray(g.findings) ? g.findings : []));
  const uncheckedGroups: any[] = groups.filter((g) => ['error', 'partial', 'forbidden'].includes(g.status));
  const totalFindingsCount: number = Number(review.summary?.totalFindings ?? allLocalFindings.length);
  const visibleFindings: any[] = selectedGroupFilter
    ? (groups.find((g) => g.key === selectedGroupFilter)?.findings || [])
    : pagedItems;
  const hiddenCount = selectedGroupFilter
    ? Math.max(0, Number(groups.find((g) => g.key === selectedGroupFilter)?.findingCount || 0) - visibleFindings.length)
    : Math.max(0, totalFindingsCount - visibleFindings.length);

  const normalizeCanonicalAssetClass = (raw: string): string => {
    const v = String(raw || '').trim();
    if (v === 'TSCĐ hữu hình' || v === 'Tài sản cố định hữu hình') return 'Tài sản cố định hữu hình';
    if (v === 'TSCĐ vô hình' || v === 'Tài sản cố định vô hình') return 'Tài sản cố định vô hình';
    if (v === 'Công cụ dụng cụ' || v === 'CCDC') return 'Công cụ dụng cụ';
    return '';
  };

  const openDraftModal = (f: any) => {
    if (!canCreateAsset) return;
    const prefill = f?.draftAction?.prefill || {};
    const initName = String(prefill.name || f.title || '').trim();
    // Do NOT auto-force ambiguous asset class or employee; let user confirm explicitly
    const initClass = f.confidence === 'high' ? normalizeCanonicalAssetClass(String(prefill.assetClass || '')) : '';
    const initDate = String(prefill.purchaseDate || f.date || '').slice(0, 10);
    const initPrice = prefill.originalPrice !== undefined ? String(prefill.originalPrice) : (f.amountVnd ? String(f.amountVnd) : '');
    const initVoucher = String(prefill.purchaseVoucherCode || f.refCode || '');
    const sourceIds = Array.isArray(prefill.sourceIds) ? prefill.sourceIds : [];
    const initSourceDocId = String(prefill.sourceDocumentId || sourceIds[0] || '');
    const initSupplier = String(prefill.supplierName || '');
    draftInitialRef.current = {
      name: initName,
      assetClass: initClass,
      date: initDate,
      price: initPrice,
      serial: '',
      voucherCode: initVoucher,
      department: '',
      employeeId: '',
    };
    draftIdempotencyKeyRef.current = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `vico-asset-draft-${crypto.randomUUID()}`
      : `vico-asset-draft-${Date.now()}-${initVoucher}`;
    draftSubmitLockRef.current = false;
    setDraftDiscardConfirmOpen(false);
    setDraftFinding(f);
    setDraftName(initName);
    setDraftClass(initClass);
    setDraftDate(initDate);
    setDraftPrice(initPrice);
    setDraftSerial('');
    setDraftVoucherCode(initVoucher);
    setDraftSourceDocumentId(initSourceDocId);
    setDraftSupplierName(initSupplier);
    setDraftDepartment('');
    setDraftDepartmentId('');
    setDraftEmployeeId('');
    setDraftEmployeeName('');
  };

  const isDraftDirty = Boolean(draftFinding) && (
    draftName !== draftInitialRef.current.name
    || draftClass !== draftInitialRef.current.assetClass
    || draftDate !== draftInitialRef.current.date
    || draftPrice !== draftInitialRef.current.price
    || draftSerial !== draftInitialRef.current.serial
    || draftVoucherCode !== draftInitialRef.current.voucherCode
    || draftDepartment !== draftInitialRef.current.department
    || draftEmployeeId !== draftInitialRef.current.employeeId
  );

  const requestCloseDraftModal = () => {
    if (draftSubmitting || draftSubmitLockRef.current) return;
    if (isDraftDirty) {
      setDraftDiscardConfirmOpen(true);
      return;
    }
    setDraftDiscardConfirmOpen(false);
    setDraftFinding(null);
  };

  const confirmDiscardDraftModal = () => {
    setDraftDiscardConfirmOpen(false);
    setDraftFinding(null);
  };

  const handleConfirmSaveAssetDraft = async () => {
    if (draftSubmitting || draftSubmitLockRef.current) return;
    const cleanName = draftName.trim();
    const numericPrice = Math.round(Number(draftPrice || 0));
    if (!cleanName) {
      message.warning('Vui lòng nhập tên tài sản hoặc công cụ dụng cụ.');
      return;
    }
    if (!draftClass) {
      message.warning('Vui lòng xác nhận phân loại tài sản (TSCĐ hoặc CCDC) trước khi lưu.');
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      message.warning('Vui lòng nhập nguyên giá hợp lệ lớn hơn 0.');
      return;
    }
    if (draftDate && !/^\d{4}-\d{2}-\d{2}$/.test(draftDate)) {
      message.warning('Ngày mua không đúng định dạng YYYY-MM-DD.');
      return;
    }
    draftSubmitLockRef.current = true;
    setDraftSubmitting(true);
    try {
      const voucherRef = draftVoucherCode.trim();
      const canonicalClass = normalizeCanonicalAssetClass(draftClass);
      const idempotencyKey = draftIdempotencyKeyRef.current || undefined;
      const res = await api.post('/collections/asset_items', {
        record: {
          name: cleanName,
          category: canonicalClass,
          assetClass: canonicalClass,
          purchaseDate: draftDate || new Date().toISOString().slice(0, 10),
          originalPrice: numericPrice,
          serialNumber: draftSerial.trim(),
          invoiceNumber: voucherRef,
          purchaseVoucherCode: voucherRef,
          sourceDocumentId: draftSourceDocumentId || undefined,
          supplierName: draftSupplierName || undefined,
          companyId: review?.companyId || undefined,
          idempotencyKey,
          department: draftDepartment,
          departmentId: draftDepartmentId || undefined,
          assignedToId: draftEmployeeId || undefined,
          assignedToName: draftEmployeeId ? (draftEmployeeName || undefined) : undefined,
          status: 'Đang sử dụng',
          notes: `Lập từ đề xuất đối chiếu Vico (${draftFinding?.id || ''})`,
        },
      }, idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : undefined);
      const createdCode = res.data?.record?.code || res.data?.record?.key || cleanName;
      message.success(`Đã lưu thẻ tài sản ${createdCode} sau khi xác nhận.`);
      setDraftDiscardConfirmOpen(false);
      setDraftFinding(null);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu thẻ tài sản nháp.');
    } finally {
      draftSubmitLockRef.current = false;
      setDraftSubmitting(false);
    }
  };

  const handleLoadNextPage = async () => {
    if (loadingNextPage) return;
    setLoadingNextPage(true);
    try {
      if (review.reviewId) {
        const res = await api.post('/ai/review/page', {
          reviewId: review.reviewId,
          offset: nextOffset,
          limit: 5,
          companyId: review.companyId || '',
        });
        const nextItems = Array.isArray(res.data?.items) ? res.data.items : [];
        setPagedItems((prev) => {
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...nextItems.filter((x: any) => !seen.has(x.id))];
        });
        setHasMoreServer(Boolean(res.data?.hasMore));
        setNextOffset(Number(res.data?.nextOffset ?? (nextOffset + nextItems.length)));
        return;
      }
      // Local fallback when snapshot was loaded from older history without reviewId
      setPagedItems((prev) => allLocalFindings.slice(0, prev.length + 5));
      setHasMoreServer(pagedItems.length + 5 < allLocalFindings.length);
    } catch (err: any) {
      // Fallback to local items if snapshot cache expired on server restart
      if (pagedItems.length < allLocalFindings.length) {
        setPagedItems(allLocalFindings.slice(0, pagedItems.length + 5));
        setHasMoreServer(pagedItems.length + 5 < allLocalFindings.length);
      } else {
        message.error(err?.response?.data?.message || 'Không thể tải thêm trang kết quả.');
      }
    } finally {
      setLoadingNextPage(false);
    }
  };

  const handleRetryGroup = async (groupKey: string) => {
    setRetryingKey(groupKey);
    try {
      const res = await api.post('/ai/review/retry-group', {
        groupKey,
        dateFrom: review.periodApplied?.dateFrom || '',
        dateTo: review.periodApplied?.dateTo || '',
        periodPreset: review.periodApplied?.preset || '',
        companyId: review.companyId || '',
      });
      if (res.data?.group) {
        setGroupOverrides((prev) => ({ ...prev, [groupKey]: res.data.group }));
        message.success(`Đã kiểm tra lại nhóm ${res.data.group.label}.`);
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể kiểm tra lại nhóm này.');
    } finally {
      setRetryingKey(null);
    }
  };

  const handleExportChecklist = () => {
    try {
      const rows = (pagedItems.length >= allLocalFindings.length ? pagedItems : allLocalFindings).map((f, idx) => ({
        STT: idx + 1,
        'Mã quy tắc': f.ruleId || '',
        'Mức độ': f.severity === 'urgent' ? 'Khẩn cấp' : f.severity === 'missing' ? 'Còn thiếu' : 'Cần xác minh',
        'Phân hệ': groups.find((g) => g.key === f.group)?.label || f.group,
        'Nội dung phát hiện': f.title || '',
        'Mã chứng từ': f.refCode || '',
        'Ngày': f.date || '',
        'Số tiền': f.amountVnd !== null && f.amountVnd !== undefined ? Number(f.amountVnd) : '',
        'Tiền tệ': f.currency || 'VND',
        'Nguồn đối chiếu': f.source || '',
        'Lý do': f.reason || '',
        'Thao tác đề xuất': f.action || '',
      }));
      const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'Kết quả': 'Không có phát hiện cần xử lý trong lần rà soát này.' }]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Danh_sach_ra_soat');
      XLSX.writeFile(wb, `KIYOVN_ERP_Ra_soat_${String(review.checkedAt || '').slice(0, 10) || 'hom_nay'}.xlsx`);
      message.success('Đã xuất danh sách kiểm tra ra tệp Excel.');
    } catch {
      message.error('Không xuất được danh sách kiểm tra.');
    }
  };

  const groupFilterOptions = [
    { label: `Tất cả nhóm ưu tiên (${totalFindingsCount})`, value: '' },
    ...groups.map((g) => ({
      label: `${g.label} (${g.findingCount || 0})`,
      value: g.key,
    })),
  ];

  return (
    <div
      style={{
        border: '1px solid var(--border-color, #E2E8F0)',
        borderRadius: 8,
        background: 'var(--bg-surface, #FFFFFF)',
        padding: 12,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>
          Kết quả rà soát {groups.length} phân hệ KIYOVN ERP ({review.periodApplied?.label || 'GMT+7'}) - Tổng thực: {totalFindingsCount} mục ({review.summary?.urgentCount || 0} khẩn cấp, {review.summary?.missingCount || 0} thiếu, {review.summary?.suspectCount || 0} xác minh)
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <Select
            aria-label="Xem theo nhóm"
            value={selectedGroupFilter}
            onChange={(val) => setSelectedGroupFilter(String(val || ''))}
            options={groupFilterOptions}
            style={{ minWidth: 0, width: 'min(220px, 100%)', maxWidth: '100%' }}
          />
          {uncheckedGroups.length > 0 && (
            <Button onClick={() => setShowUnchecked((v) => !v)}>
              Nguồn chưa kiểm tra ({uncheckedGroups.length})
            </Button>
          )}
          <Button icon={<FileTextOutlined />} onClick={handleExportChecklist}>
            Xuất danh sách kiểm tra
          </Button>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {groups.map((g) => {
          const st = REVIEW_STATUS_META[g.status] || { color: 'default', label: g.statusLabel || g.status };
          const canRetry = g.status === 'error' || g.status === 'partial';
          return (
            <div
              key={g.key}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '3px 8px',
                borderRadius: 6,
                border: '1px solid var(--border-color, #E2E8F0)',
                fontSize: 12,
                color: 'var(--text-primary, #0F172A)',
                cursor: 'pointer',
                background: selectedGroupFilter === g.key ? '#E0F2F1' : 'transparent',
              }}
              onClick={() => setSelectedGroupFilter((prev) => (prev === g.key ? '' : g.key))}
            >
              <span>{g.label}</span>
              <Tag color={st.color}>{g.findingCount > 0 ? `${g.findingCount} mục` : st.label}</Tag>
              {canRetry && (
                <Button
                  icon={<ReloadOutlined />}
                  loading={retryingKey === g.key}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleRetryGroup(g.key);
                  }}
                >
                  Thử lại nhóm lỗi
                </Button>
              )}
            </div>
          );
        })}
      </div>

      {showUnchecked && uncheckedGroups.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {uncheckedGroups.map((ug) => (
            <div
              key={`unchecked-${ug.key}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '6px 8px',
                borderRadius: 6,
                border: '1px solid var(--border-color, #E2E8F0)',
                fontSize: 12,
              }}
            >
              <span>
                {ug.label}: {ug.statusLabel} (đã đọc {ug.checkedRecords || 0}/{ug.totalRecords || 0} dòng)
              </span>
              {(ug.status === 'error' || ug.status === 'partial') && (
                <Button
                  icon={<ReloadOutlined />}
                  loading={retryingKey === ug.key}
                  onClick={() => void handleRetryGroup(ug.key)}
                >
                  Thử lại
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      {visibleFindings.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {visibleFindings.map((f) => (
            <div
              key={f.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
                padding: '8px 10px',
                borderRadius: 6,
                border: '1px solid var(--border-color, #E2E8F0)',
                fontSize: 13,
              }}
            >
              <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                <div style={{ color: 'var(--text-primary, #0F172A)' }}>
                  <Tag color={f.severity === 'urgent' ? 'error' : f.severity === 'missing' ? 'warning' : 'processing'}>
                    {f.severity === 'urgent' ? 'Khẩn cấp' : f.severity === 'missing' ? 'Còn thiếu' : 'Xác minh'}
                  </Tag>{' '}
                  {f.title}
                  {f.refCode ? ` [${f.refCode}]` : ''}
                  {f.amountVnd !== null && f.amountVnd !== undefined ? ` - ${(Number(f.amountVnd) || 0).toLocaleString('vi-VN')} ${f.currency || '₫'}` : ''}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary, #475569)', marginTop: 2 }}>
                  {f.reason}
                </div>
                {f.action && (
                  <div style={{ fontSize: 12, color: 'var(--text-secondary, #0F766E)', marginTop: 2 }}>
                    Hướng xử lý: {f.action}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Button onClick={() => setEvidenceFinding(f)}>
                  Xem bằng chứng
                </Button>
                {canCreateAsset && f.draftAction && (
                  <Button
                    type="primary"
                    data-testid="vico-create-draft-asset-btn"
                    data-finding-id={f.id || ''}
                    data-ref-code={f.refCode || ''}
                    onClick={() => openDraftModal(f)}
                  >
                    Tạo nháp
                  </Button>
                )}
                {f.route && (
                  <Button icon={<LinkOutlined />} onClick={() => onOpenRoute(f.route)}>
                    Mở chứng từ nguồn
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {!selectedGroupFilter && (hasMoreServer || hiddenCount > 0) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Button loading={loadingNextPage} onClick={() => void handleLoadNextPage()}>
            Xem tiếp ({hiddenCount} mục chưa hiển thị)
          </Button>
        </div>
      )}

      {/* Evidence Detail Modal */}
      <Modal
        open={Boolean(evidenceFinding)}
        title="Bằng chứng đối chiếu"
        width={680}
        onCancel={() => setEvidenceFinding(null)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setEvidenceFinding(null)}>Đóng</Button>
            {evidenceFinding?.route && (
              <Button
                type="primary"
                icon={<LinkOutlined />}
                onClick={() => {
                  const target = evidenceFinding.route;
                  setEvidenceFinding(null);
                  onOpenRoute(target);
                }}
              >
                Mở chứng từ nguồn
              </Button>
            )}
          </div>
        }
      >
        {evidenceFinding && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 14 }}>
            <div>{evidenceFinding.title}</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div>Mã quy tắc: {evidenceFinding.ruleId || 'Không có'}</div>
              <div>Mã chứng từ: {evidenceFinding.refCode || 'Không có'}</div>
              <div>Ngày chứng từ: {evidenceFinding.date || 'Không ghi'}</div>
              <div>
                Số tiền: {evidenceFinding.amountVnd !== null && evidenceFinding.amountVnd !== undefined
                  ? `${Number(evidenceFinding.amountVnd).toLocaleString('vi-VN')} ${evidenceFinding.currency || 'VND'}`
                  : 'Không áp dụng'}
              </div>
              {evidenceFinding.expectedValue !== null && evidenceFinding.expectedValue !== undefined && (
                <div>Giá trị kỳ vọng: {String(evidenceFinding.expectedValue)}</div>
              )}
              {evidenceFinding.actualValue !== null && evidenceFinding.actualValue !== undefined && (
                <div>Giá trị thực tế: {String(evidenceFinding.actualValue)}</div>
              )}
            </div>
            {evidenceFinding.calculationFormula && (
              <div>Phép tính đối chiếu: {evidenceFinding.calculationFormula}</div>
            )}
            <div>Nguồn dữ liệu: {evidenceFinding.source || 'Hệ thống KIYOVN ERP'}</div>
            {Array.isArray(evidenceFinding.relatedCodes) && evidenceFinding.relatedCodes.length > 0 && (
              <div>Chứng từ liên quan: {evidenceFinding.relatedCodes.join(', ')}</div>
            )}
            <div>Lý do: {evidenceFinding.reason}</div>
            <div>Hướng xử lý: {evidenceFinding.action}</div>
            {Array.isArray(evidenceFinding.evidence?.uncertainties) && evidenceFinding.evidence.uncertainties.length > 0 && (
              <div>Phần cần xác minh thêm: {evidenceFinding.evidence.uncertainties.join('; ')}</div>
            )}
          </div>
        )}
      </Modal>

      {/* Draft Asset Modal (only pre-fills sourced values; NEVER writes DB until user explicitly confirms!) */}
      <Modal
        open={Boolean(draftFinding)}
        title="Tạo nháp thẻ tài sản từ chứng từ đối chiếu"
        width={680}
        onCancel={requestCloseDraftModal}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
            <Button onClick={requestCloseDraftModal}>Hủy</Button>
            <Button type="primary" loading={draftSubmitting} disabled={draftSubmitting} onClick={() => void handleConfirmSaveAssetDraft()}>
              Xác nhận tạo thẻ tài sản
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
            Biểu mẫu nháp điền sẵn từ chứng từ nguồn ({draftVoucherCode || 'đối chiếu Vico'}). Dữ liệu chưa được ghi vào hệ thống cho đến khi bạn bấm xác nhận.
          </div>
          <div className="kiyovn-modal-form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label>Tên thiết bị / tài sản</label>
              <Input value={draftName} onChange={(e) => setDraftName(e.target.value)} placeholder="Nhập tên tài sản" />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label>Phân loại tài sản</label>
              <Select
                value={draftClass || undefined}
                onChange={(v) => setDraftClass(String(v || ''))}
                placeholder="Chọn phân loại sau khi xác nhận"
                options={[
                  { label: 'Tài sản cố định hữu hình (TK 211)', value: 'Tài sản cố định hữu hình' },
                  { label: 'Tài sản cố định vô hình (TK 213)', value: 'Tài sản cố định vô hình' },
                  { label: 'Công cụ dụng cụ (TK 153/242)', value: 'Công cụ dụng cụ' },
                ]}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label>Ngày mua</label>
              <DatePicker
                value={draftDate || undefined}
                onChange={(_d: any, dateString?: string) => setDraftDate(String(dateString || _d || '').slice(0, 10))}
                placeholder="Chọn ngày mua"
                style={{ width: '100%' }}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label>Nguyên giá đề xuất (VND)</label>
              <Input value={draftPrice} onChange={(e) => setDraftPrice(e.target.value)} placeholder="0" />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label>Số serial</label>
              <Input value={draftSerial} onChange={(e) => setDraftSerial(e.target.value)} placeholder="Nhập số serial thực tế nếu có" />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label>Mã chứng từ nguồn</label>
              <Input value={draftVoucherCode} onChange={(e) => setDraftVoucherCode(e.target.value)} placeholder="Số hóa đơn / phiếu chi" />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label>Bộ phận sử dụng</label>
              <DepartmentSelect
                value={draftDepartment}
                onChange={(v) => {
                  const val = String(v || '');
                  setDraftDepartment(val);
                  if (!val) setDraftDepartmentId('');
                }}
                onSelectDepartment={(dept: any) => {
                  setDraftDepartment(dept?.name || '');
                  setDraftDepartmentId(dept?.key || dept?.id || '');
                }}
                placeholder="Chọn bộ phận"
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label>Người nhận quản lý</label>
              <EmployeeSelect
                value={draftEmployeeId}
                valueKey="id"
                onChange={(val) => {
                  const nextId = String(val || '');
                  setDraftEmployeeId(nextId);
                  if (!nextId) setDraftEmployeeName('');
                }}
                onSelectEmployee={(emp) => {
                  setDraftEmployeeId(emp?.id || '');
                  setDraftEmployeeName(emp?.name || emp?.fullName || '');
                }}
                placeholder="Chọn theo mã hoặc tên nhân sự"
              />
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={draftDiscardConfirmOpen}
        title="Bỏ thay đổi nháp thẻ tài sản"
        width={460}
        onCancel={() => setDraftDiscardConfirmOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
            <Button onClick={() => setDraftDiscardConfirmOpen(false)}>Tiếp tục chỉnh sửa</Button>
            <Button type="primary" danger onClick={confirmDiscardDraftModal}>
              Bỏ thay đổi
            </Button>
          </div>
        }
      >
        <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)', lineHeight: 1.5 }}>
          Biểu mẫu nháp thẻ tài sản có thay đổi chưa lưu. Nếu đóng ngay bây giờ, các nội dung vừa chỉnh sửa sẽ không được lưu vào hệ thống.
        </div>
      </Modal>
    </div>
  );
};

const ToolCallCard: React.FC<{ call: AiToolCallRecord }> = ({ call }) => {
  const [expanded, setExpanded] = useState(call.status === 'error');
  const isRunning = call.status === 'running';
  const isSuccess = call.status === 'success';

  return (
    <div
      style={{
        border: '1px solid var(--border-color, #E2E8F0)',
        borderRadius: 6,
        background: 'var(--bg-surface, #FFFFFF)',
        overflow: 'hidden',
      }}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={() => setExpanded((v) => !v)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setExpanded((v) => !v); }}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '6px 10px',
          cursor: 'pointer',
          fontSize: 13,
          color: 'var(--text-primary, #0F172A)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          {isRunning ? (
            <LoadingOutlined style={{ color: '#009688', fontSize: 15 }} />
          ) : isSuccess ? (
            <CheckCircleOutlined style={{ color: '#16A34A', fontSize: 15 }} />
          ) : (
            <CloseCircleOutlined style={{ color: '#DC2626', fontSize: 15 }} />
          )}
          <span style={{ color: 'var(--text-primary, #0F172A)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {resolveToolDisplayLabel(call)}
          </span>
        </div>
      </div>
      {expanded && (
        <div style={{ padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12, color: 'var(--text-secondary, #475569)' }}>
          <div>
            <div style={{ color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Tham số đầu vào:</div>
            <pre
              style={{
                margin: 0,
                padding: 8,
                borderRadius: 6,
                border: '1px solid var(--border-color, #E2E8F0)',
                background: 'var(--bg-surface, #FFFFFF)',
                overflowX: 'auto',
                maxHeight: 180,
                fontSize: 12,
                fontFamily: 'monospace',
              }}
            >
              {JSON.stringify(call.args || {}, null, 2)}
            </pre>
          </div>
          {!isRunning && (
            <div>
              <div style={{ color: call.error ? '#DC2626' : '#64748B', marginBottom: 4 }}>
                {call.error ? 'Lỗi thực thi:' : 'Kết quả trả về:'}
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: 8,
                  borderRadius: 6,
                  border: `1px solid ${call.error ? '#FECACA' : '#E2E8F0'}`,
                  background: 'var(--bg-surface, #FFFFFF)',
                  overflowX: 'auto',
                  maxHeight: 240,
                  fontSize: 12,
                  fontFamily: 'monospace',
                  color: call.error ? '#B91C1C' : '#0F172A',
                }}
              >
                {call.error ? call.error : JSON.stringify(call.result ?? {}, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const AiAgentModule: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<ActiveTab>('agent');
  const [loadingInit, setLoadingInit] = useState(false);

  // Providers & Connections (9Router style)
  const [providers, setProviders] = useState<AiProviderSpec[]>([]);
  const [connections, setConnections] = useState<AiProviderConnection[]>([]);
  const [connModalOpen, setConnModalOpen] = useState(false);
  const [editingConn, setEditingConn] = useState<AiProviderConnection | null>(null);
  const [connSubmitting, setConnSubmitting] = useState(false);

  // Connection form fields
  const [formProvider, setFormProvider] = useState('codex');
  const [formAuthType, setFormAuthType] = useState<'oauth' | 'device_code' | 'apikey'>('device_code');
  const [formName, setFormName] = useState('');
  const [formBaseUrl, setFormBaseUrl] = useState('');
  const [formModel, setFormModel] = useState('');
  const [formApiKey, setFormApiKey] = useState('');
  const [formPriority, setFormPriority] = useState('100');
  const [formOAuthClientId, setFormOAuthClientId] = useState('');
  const [formOAuthClientSecret, setFormOAuthClientSecret] = useState('');

  // Domain OAuth waiting state (OpenRouter / Google - zero paste, auto-closes via postMessage)
  const [oauthWaiting, setOauthWaiting] = useState<{ authUrl: string; callbackUrl: string } | null>(null);

  // Device Code state (OpenAI Codex & GitHub Copilot - zero localhost, zero paste, auto-polls)
  const [deviceAuth, setDeviceAuth] = useState<{ sessionId: string; provider: string; userCode: string; verificationUri: string; verificationUriComplete: string } | null>(null);
  const [devicePolling, setDevicePolling] = useState(false);
  const devicePollTimerRef = useRef<number | null>(null);
  const devicePollActiveRef = useRef(false);
  const authPopupRef = useRef<Window | null>(null);

  const openCenteredAuthPopup = () => {
    const width = 540;
    const height = 720;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
    const popup = window.open(
      'about:blank',
      'kiyo_ai_auth_popup',
      `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes,status=no,toolbar=no,menubar=no`,
    );
    authPopupRef.current = popup;
    popup?.focus();
    return popup;
  };

  const closeAuthPopup = () => {
    try {
      if (authPopupRef.current && !authPopupRef.current.closed) {
        authPopupRef.current.close();
      }
    } catch {
      // Ignore cross-origin close errors
    }
    authPopupRef.current = null;
  };

  const [mobileVicoSidebarOpen, setMobileVicoSidebarOpen] = useState(false);

  useEffect(() => {
    const onToggleSidebar = () => setMobileVicoSidebarOpen((v) => !v);
    window.addEventListener('kiyovn:vico-toggle-sidebar', onToggleSidebar);
    return () => window.removeEventListener('kiyovn:vico-toggle-sidebar', onToggleSidebar);
  }, []);

  // Agent Sessions & Chat
  const INITIAL_VISIBLE_MESSAGES = 14;
  const LOAD_MORE_MESSAGES_STEP = 15;
  const [sessions, setSessions] = useState<AiAgentSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState('');
  const [hrPage,setHrPage] = useState<HrPage|null>(null);
  useEffect(()=>setHrPage(null),[activeSessionId,user?.role]);
  const [messages, setMessages] = useState<AiAgentMessage[]>([]);
  const [visibleMsgCount, setVisibleMsgCount] = useState<number>(INITIAL_VISIBLE_MESSAGES);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const prependScrollRef = useRef<{ active: boolean; prevHeight: number; prevTop: number }>({
    active: false,
    prevHeight: 0,
    prevTop: 0,
  });
  const stickToBottomRef = useRef<boolean>(true);
  const [selectedConnectionId, setSelectedConnectionId] = useState('');
  const [selectedModel, setSelectedModel] = useState('');
  const [autoFallback, setAutoFallback] = useState(true);
  const [promptInput, setPromptInput] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<AiAgentAttachment[]>([]);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [liveStatus, setLiveStatus] = useState('');
  const [liveToolCalls, setLiveToolCalls] = useState<AiToolCallRecord[]>([]);
  const [liveUiCards, setLiveUiCards] = useState<VicoUiCard[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);

  // Long-Term Memories tab
  const [memories, setMemories] = useState<AiAgentMemory[]>([]);
  const [newMemoryCategory, setNewMemoryCategory] = useState('business_rule');
  const [newMemoryContent, setNewMemoryContent] = useState('');
  const [memorySubmitting, setMemorySubmitting] = useState(false);

  // MCP Server tab
  const [mcpTools, setMcpTools] = useState<AiMcpToolDescriptor[]>([]);
  const [mcpToolSearch, setMcpToolSearch] = useState('');
  const [mcpToolCategory, setMcpToolCategory] = useState('all');
  const [mcpEndpointPath, setMcpEndpointPath] = useState('/api/v1/mcp');
  const [mcpKeys, setMcpKeys] = useState<AiMcpApiKey[]>([]);
  const [newKeyName, setNewKeyName] = useState('');
  const [createdRawKey, setCreatedRawKey] = useState('');
  const [testToolModal, setTestToolModal] = useState<AiMcpToolDescriptor | null>(null);
  const [testToolArgsText, setTestToolArgsText] = useState('{}');
  const [testToolResult, setTestToolResult] = useState<any>(null);
  const [testToolRunning, setTestToolRunning] = useState(false);

  const selectedProviderSpec = useMemo(
    () => providers.find((p) => p.id === formProvider) || providers[0] || null,
    [providers, formProvider],
  );

  const activeConnection = useMemo(
    () => connections.find((c) => c.id === selectedConnectionId) || connections.find((c) => c.status === 'active') || null,
    [connections, selectedConnectionId],
  );

  // Danh sách toàn bộ model khả dụng trên tất cả tài khoản AI đang kết nối (kèm tìm kiếm)
  const allAvailableModelOptions = useMemo(() => {
    const activeConns = connections.filter((c) => c.status !== 'disabled');
    const seen = new Set<string>();
    const list: Array<{ value: string; label: string }> = [];

    for (const conn of activeConns) {
      const spec = providers.find((p) => p.id === conn.provider);
      const mergedModels = new Map<string, string>();
      for (const m of conn.models || []) {
        if (m?.id) mergedModels.set(m.id, m.name || m.id);
      }
      if (conn.defaultModel && !mergedModels.has(conn.defaultModel)) {
        mergedModels.set(conn.defaultModel, conn.defaultModel);
      }
      for (const m of spec?.models || []) {
        if (m?.id && !mergedModels.has(m.id)) mergedModels.set(m.id, m.name || m.id);
      }
      mergedModels.forEach((mName, mId) => {
        const key = `${conn.id}::${mId}`;
        if (seen.has(key)) return;
        seen.add(key);
        const displayModel = mName || mId;
        list.push({
          value: key,
          label: activeConns.length > 1 ? `${displayModel} - ${conn.name}` : displayModel,
        });
      });
    }

    if (list.length === 0) {
      for (const spec of providers) {
        for (const m of spec.models || []) {
          const key = `catalog::${m.id}`;
          if (seen.has(key)) continue;
          seen.add(key);
          list.push({
            value: key,
            label: m.name || m.id,
          });
        }
      }
    }
    return list;
  }, [connections, providers]);

  const selectedUnifiedModelValue = useMemo(() => {
    if (activeConnection && selectedModel) {
      const exact = `${activeConnection.id}::${selectedModel}`;
      if (allAvailableModelOptions.some((o) => o.value === exact)) return exact;
    }
    return allAvailableModelOptions[0]?.value || undefined;
  }, [activeConnection, selectedModel, allAvailableModelOptions]);

  const handleSelectUnifiedModel = (compositeVal: string) => {
    const raw = String(compositeVal || '');
    const sep = raw.indexOf('::');
    if (sep <= 0) return;
    const connId = raw.slice(0, sep);
    const modelId = raw.slice(sep + 2);
    if (connId !== 'catalog') {
      setSelectedConnectionId(connId);
    }
    setSelectedModel(modelId);
  };

  const handleInlineConnectionModelChange = async (conn: AiProviderConnection, nextModel: string) => {
    const cleanModel = String(nextModel || '').trim();
    if (!cleanModel || cleanModel === conn.defaultModel) return;
    try {
      await aiAgentApi.updateConnection(conn.id, { defaultModel: cleanModel });
      setConnections((prev) => prev.map((c) => (c.id === conn.id ? { ...c, defaultModel: cleanModel } : c)));
      if (selectedConnectionId === conn.id) setSelectedModel(cleanModel);
      message.success(`Đã đổi model mặc định của ${conn.name} sang ${cleanModel}.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không đổi được model mặc định.');
    }
  };

  const handleRefreshAllModels = async () => {
    const activeConns = connections.filter((c) => c.status !== 'disabled');
    if (!activeConns.length) {
      message.warning('Chưa có tài khoản AI nào đang hoạt động để tải danh sách model.');
      return;
    }
    setLoadingInit(true);
    try {
      let total = 0;
      for (const conn of activeConns) {
        try {
          const { data } = await aiAgentApi.discoverModels(conn.id);
          total += data.models.length;
        } catch {
          // Ignore individual provider failures when refreshing all
        }
      }
      await loadAll();
      message.success(`Đã đồng bộ danh sách ${total} model khả dụng từ các tài khoản AI.`);
    } finally {
      setLoadingInit(false);
    }
  };

  const fullMcpUrl = typeof window !== 'undefined'
    ? `${window.location.origin}${mcpEndpointPath}`
    : mcpEndpointPath;

  const loadAll = async () => {
    setLoadingInit(true);
    try {
      const [provRes, connRes, sessRes, toolsRes, keysRes, memRes] = await Promise.all([
        aiAgentApi.getProviders(),
        aiAgentApi.listConnections(),
        aiAgentApi.listSessions(),
        aiAgentApi.listMcpTools(),
        aiAgentApi.listMcpKeys(),
        aiAgentApi.listMemories().catch(() => ({ data: { memories: [] } })),
      ]);
      const provList = provRes.data?.providers || [];
      const connList = connRes.data?.connections || [];
      const sessList = sessRes.data?.sessions || [];
      setProviders(provList);
      setConnections(connList);
      setSessions(sessList);
      setMcpTools(toolsRes.data?.tools || []);
      if (toolsRes.data?.endpointPath) setMcpEndpointPath(toolsRes.data.endpointPath);
      setMcpKeys(keysRes.data?.keys || []);
      setMemories(memRes.data?.memories || []);

      const firstActive = connList.find((c) => c.status === 'active') || connList[0];
      if (firstActive && !selectedConnectionId) {
        setSelectedConnectionId(firstActive.id);
        setSelectedModel(firstActive.defaultModel);
      }
      if (sessList.length > 0 && !activeSessionId) {
        setActiveSessionId(sessList[0].id);
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được dữ liệu Vico.');
    } finally {
      setLoadingInit(false);
    }
  };

  useEffect(() => {
    void loadAll();
    const onOAuthMessage = (event: MessageEvent) => {
      if (event.data?.type !== 'KIYO_AI_OAUTH_CALLBACK') return;
      const payload = event.data.payload || {};
      setOauthWaiting(null);
      closeAuthPopup();
      if (payload.ok && payload.connection) {
        message.success(`Đã đăng nhập thành công: ${payload.connection.name}`);
        setConnModalOpen(false);
        void loadAll().then(() => {
          setSelectedConnectionId(payload.connection.id);
          setSelectedModel(payload.connection.defaultModel);
        });
      } else {
        message.error(payload.message || 'Đăng nhập OAuth thất bại.');
      }
    };
    window.addEventListener('message', onOAuthMessage);
    return () => {
      window.removeEventListener('message', onOAuthMessage);
      devicePollActiveRef.current = false;
      if (devicePollTimerRef.current) window.clearTimeout(devicePollTimerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setVisibleMsgCount(INITIAL_VISIBLE_MESSAGES);
    stickToBottomRef.current = true;
    prependScrollRef.current.active = false;
    if (!activeSessionId) {
      setMessages([]);
      setLoadingMessages(false);
      return;
    }
    let cancelled = false;
    setLoadingMessages(true);
    void aiAgentApi.listMessages(activeSessionId)
      .then((res) => {
        if (!cancelled) {
          setMessages(res.data?.messages || []);
          stickToBottomRef.current = true;
        }
      })
      .catch(() => {
        if (!cancelled) setMessages([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSessionId]);

  const visibleMessages = useMemo(
    () => (messages.length > visibleMsgCount ? messages.slice(-visibleMsgCount) : messages),
    [messages, visibleMsgCount],
  );
  const hiddenOlderCount = Math.max(0, messages.length - visibleMessages.length);

  const handleLoadOlderMessages = () => {
    const el = chatScrollRef.current;
    if (!el || hiddenOlderCount <= 0 || prependScrollRef.current.active) return;
    prependScrollRef.current = {
      active: true,
      prevHeight: el.scrollHeight,
      prevTop: el.scrollTop,
    };
    setVisibleMsgCount((prev) => prev + LOAD_MORE_MESSAGES_STEP);
  };

  const handleChatScroll = () => {
    const el = chatScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 80;
    if (el.scrollTop <= 48 && hiddenOlderCount > 0 && !prependScrollRef.current.active) {
      handleLoadOlderMessages();
    }
  };

  useLayoutEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    if (prependScrollRef.current.active) {
      const delta = el.scrollHeight - prependScrollRef.current.prevHeight;
      el.scrollTop = prependScrollRef.current.prevTop + delta;
      prependScrollRef.current.active = false;
      return;
    }
    if (stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [visibleMessages, activeSessionId, isStreaming, liveToolCalls, liveUiCards, liveStatus]);

  const stopDevicePolling = () => {
    devicePollActiveRef.current = false;
    if (devicePollTimerRef.current) {
      window.clearTimeout(devicePollTimerRef.current);
      devicePollTimerRef.current = null;
    }
    setDevicePolling(false);
  };

  const openAddConnectionModal = (presetProviderId?: string) => {
    stopDevicePolling();
    const targetId = presetProviderId || 'codex';
    const spec = providers.find((p) => p.id === targetId) || providers[0];
    setEditingConn(null);
    setFormProvider(spec?.id || 'codex');
    setFormAuthType((spec?.authTypes?.[0] as any) || 'apikey');
    setFormName('');
    setFormBaseUrl(spec?.baseUrl || '');
    setFormModel(spec?.defaultModel || '');
    setFormApiKey('');
    setFormPriority('100');
    setFormOAuthClientId('');
    setFormOAuthClientSecret('');
    setOauthWaiting(null);
    setDeviceAuth(null);
    setConnModalOpen(true);
  };

  const openEditConnectionModal = (conn: AiProviderConnection) => {
    stopDevicePolling();
    setEditingConn(conn);
    setFormProvider(conn.provider);
    setFormAuthType(conn.authType);
    setFormName(conn.name);
    setFormBaseUrl(conn.baseUrl);
    setFormModel(conn.defaultModel);
    setFormApiKey(conn.apiKey || '');
    setFormPriority(String(conn.priority || 100));
    setOauthWaiting(null);
    setDeviceAuth(null);
    setConnModalOpen(true);
  };

  const handleProviderChange = (providerId: string) => {
    stopDevicePolling();
    const spec = providers.find((p) => p.id === providerId);
    setFormProvider(providerId);
    setFormAuthType((spec?.authTypes?.[0] as any) || 'apikey');
    setFormBaseUrl(spec?.baseUrl || '');
    setFormModel(spec?.defaultModel || '');
    setFormOAuthClientId('');
    setFormOAuthClientSecret('');
    setOauthWaiting(null);
    setDeviceAuth(null);
  };

  const handleStartDomainOAuth = async () => {
    const authTab = openCenteredAuthPopup();
    setConnSubmitting(true);
    try {
      const { data } = await aiAgentApi.startOAuth({
        provider: formProvider,
        origin: window.location.origin,
        clientId: formOAuthClientId.trim() || undefined,
        clientSecret: formOAuthClientSecret.trim() || undefined,
        name: formName.trim() || undefined,
        defaultModel: formModel.trim() || undefined,
      });
      setOauthWaiting({ authUrl: data.authUrl, callbackUrl: data.callbackUrl });
      if (authTab && !authTab.closed) {
        authTab.location.href = data.authUrl;
        authTab.focus();
      } else {
        window.open(data.authUrl, '_blank');
      }
      message.success('Đã mở cửa sổ đăng nhập. Bấm xác nhận để tự động đăng nhập vào hệ thống.');
    } catch (err: any) {
      closeAuthPopup();
      message.error(err?.response?.data?.message || 'Không khởi tạo được liên kết đăng nhập.');
    } finally {
      setConnSubmitting(false);
    }
  };

  const handleStartDeviceLogin = async () => {
    stopDevicePolling();
    const authTab = openCenteredAuthPopup();
    setConnSubmitting(true);
    try {
      const { data } = await aiAgentApi.startDeviceAuth(formProvider);
      const targetUrl = data.verificationUriComplete || `${data.verificationUri}?user_code=${encodeURIComponent(data.userCode)}`;
      setDeviceAuth({
        sessionId: data.sessionId,
        provider: data.provider,
        userCode: data.userCode,
        verificationUri: data.verificationUri,
        verificationUriComplete: targetUrl,
      });
      if (authTab && !authTab.closed) {
        authTab.location.href = targetUrl;
        authTab.focus();
      } else {
        window.open(targetUrl, '_blank', 'noopener,noreferrer');
      }
      message.success(`Đã mở cửa sổ đăng nhập. Nhập mã ${data.userCode} để hoàn tất.`);
      setDevicePolling(true);
      devicePollActiveRef.current = true;
      let currentIntervalSec = Math.max(5, Number(data.interval || 5));

      const scheduleNextPoll = (delayMs: number) => {
        if (!devicePollActiveRef.current) return;
        if (devicePollTimerRef.current) window.clearTimeout(devicePollTimerRef.current);
        devicePollTimerRef.current = window.setTimeout(async () => {
          if (!devicePollActiveRef.current) return;
          try {
            const pollRes = await aiAgentApi.pollDeviceAuth({
              sessionId: data.sessionId,
              name: formName.trim() || undefined,
              defaultModel: formModel.trim() || undefined,
            });
            if (!devicePollActiveRef.current) return;
            if (pollRes.data.status === 'connected' && pollRes.data.connection) {
              stopDevicePolling();
              closeAuthPopup();
              message.success(`Đã đăng nhập thành công: ${pollRes.data.connection.name}`);
              setConnModalOpen(false);
              await loadAll();
              setSelectedConnectionId(pollRes.data.connection.id);
              setSelectedModel(pollRes.data.connection.defaultModel);
              return;
            }
            if (typeof pollRes.data.interval === 'number' && pollRes.data.interval > currentIntervalSec) {
              currentIntervalSec = pollRes.data.interval;
            }
            const waitSec = typeof pollRes.data.retryAfterSeconds === 'number' && pollRes.data.retryAfterSeconds > 0
              ? pollRes.data.retryAfterSeconds
              : currentIntervalSec + 1;
            scheduleNextPoll(Math.max(5500, waitSec * 1000));
          } catch (pollErr: any) {
            stopDevicePolling();
            closeAuthPopup();
            message.error(pollErr?.response?.data?.message || 'Xác thực thiết bị thất bại.');
          }
        }, delayMs);
      };

      scheduleNextPoll((currentIntervalSec + 1) * 1000);
    } catch (err: any) {
      closeAuthPopup();
      message.error(err?.response?.data?.message || 'Không khởi tạo được phiên đăng nhập.');
    } finally {
      setConnSubmitting(false);
    }
  };

  const handleDiscoverModels = async (conn: AiProviderConnection) => {
    try {
      const { data } = await aiAgentApi.discoverModels(conn.id);
      message.success(`Đã đồng bộ ${data.models.length} model thật cho ${conn.name} (mặc định: ${data.defaultModel}).`);
      await loadAll();
      if (selectedConnectionId === conn.id && data.defaultModel) {
        setSelectedModel(data.defaultModel);
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || `Không tải được danh sách model cho ${conn.name}.`);
    }
  };

  const handleSaveConnection = async () => {
    setConnSubmitting(true);
    try {
      if (editingConn) {
        await aiAgentApi.updateConnection(editingConn.id, {
          name: formName.trim() || editingConn.name,
          baseUrl: formBaseUrl.trim(),
          defaultModel: formModel.trim(),
          priority: Number(formPriority || 100),
          ...(formAuthType === 'apikey' ? { apiKey: formApiKey.trim() } : {}),
        });
        message.success('Đã cập nhật kết nối AI.');
      } else {
        const { data } = await aiAgentApi.createConnection({
          provider: formProvider,
          authType: formAuthType,
          name: formName.trim() || selectedProviderSpec?.name || formProvider,
          baseUrl: formBaseUrl.trim(),
          defaultModel: formModel.trim(),
          priority: Number(formPriority || 100),
          apiKey: formApiKey.trim(),
        });
        message.success(`Đã thêm kết nối AI: ${data.connection.name}`);
        setSelectedConnectionId(data.connection.id);
        setSelectedModel(data.connection.defaultModel);
      }
      setConnModalOpen(false);
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được kết nối AI.');
    } finally {
      setConnSubmitting(false);
    }
  };

  const handleTestConnection = async (conn: AiProviderConnection) => {
    try {
      const { data } = await aiAgentApi.testConnection(conn.id);
      message.success(`Kết nối ${conn.name} hoạt động tốt (${data.latencyMs} ms, model ${data.model}).`);
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || `Kiểm tra kết nối ${conn.name} thất bại.`);
    }
  };

  const handleToggleConnectionStatus = async (conn: AiProviderConnection) => {
    const nextStatus = conn.status === 'disabled' ? 'active' : 'disabled';
    try {
      await aiAgentApi.updateConnection(conn.id, { status: nextStatus });
      message.success(nextStatus === 'active' ? `Đã bật ${conn.name}.` : `Đã tạm tắt ${conn.name}.`);
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không đổi được trạng thái kết nối.');
    }
  };

  const handleDeleteConnection = async (conn: AiProviderConnection) => {
    try {
      await aiAgentApi.deleteConnection(conn.id);
      message.success(`Đã xóa kết nối ${conn.name}.`);
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không xóa được kết nối.');
    }
  };

  const handleCreateSession = async () => {
    try {
      const { data } = await aiAgentApi.createSession({
        title: 'Hội thoại Vico mới',
        connectionId: selectedConnectionId || undefined,
        model: selectedModel || undefined,
        autoFallback,
      });
      setSessions((prev) => [data.session, ...prev]);
      setActiveSessionId(data.session.id);
      setMessages([]);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tạo được hội thoại mới.');
    }
  };

  const handleDeleteSession = async (id: string) => {
    try {
      await aiAgentApi.deleteSession(id);
      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== id);
        if (activeSessionId === id) {
          setActiveSessionId(next[0]?.id || '');
        }
        return next;
      });
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không xóa được hội thoại.');
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Không đọc được tệp.'));
      reader.readAsDataURL(file);
    });

  const handleAttachFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const maxFiles = 10;
    const remainingSlots = Math.max(0, maxFiles - pendingAttachments.length);
    if (remainingSlots <= 0) {
      message.warning(`Tối đa ${maxFiles} tệp đính kèm cho mỗi lượt gửi.`);
      return;
    }

    const nextItems: AiAgentAttachment[] = [];
    for (const file of files.slice(0, remainingSlots)) {
      if (file.size > 20 * 1024 * 1024) {
        message.warning(`Tệp ${file.name} vượt quá 20 MB, đã bỏ qua.`);
        continue;
      }
      const lowerName = file.name.toLowerCase();
      const mimeType = file.type || (lowerName.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream');

      try {
        if (mimeType.startsWith('image/')) {
          const dataUrl = await readFileAsDataUrl(file);
          nextItems.push({ name: file.name, mimeType, size: file.size, dataUrl, previewUrl: dataUrl });
        } else if (/\.(xlsx|xls)$/i.test(lowerName)) {
          const buf = await file.arrayBuffer();
          const wb = XLSX.read(buf, { type: 'array' });
          const sheetTexts = wb.SheetNames.map((sheetName) => {
            const ws = wb.Sheets[sheetName];
            const csv = XLSX.utils.sheet_to_csv(ws);
            return `=== Sheet: ${sheetName} ===\n${csv}`;
          });
          nextItems.push({
            name: file.name,
            mimeType: mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            size: file.size,
            textContent: sheetTexts.join('\n\n').slice(0, 40000),
          });
        } else if (
          mimeType.startsWith('text/')
          || /\.(csv|json|xml|md|txt|log|html|htm|css|js|jsx|ts|tsx|mjs|cjs|py|sql|yml|yaml|env|ini|sh|conf)$/i.test(lowerName)
        ) {
          const textContent = (await file.text()).slice(0, 40000);
          nextItems.push({ name: file.name, mimeType, size: file.size, textContent });
        } else if (mimeType === 'application/pdf' || lowerName.endsWith('.pdf')) {
          const dataUrl = await readFileAsDataUrl(file);
          nextItems.push({ name: file.name, mimeType: 'application/pdf', size: file.size, dataUrl });
        } else {
          // Bất kỳ định dạng tệp nào khác (docx, zip, audio, video, binary...)
          const dataUrl = await readFileAsDataUrl(file);
          nextItems.push({ name: file.name, mimeType, size: file.size, dataUrl });
        }
      } catch {
        message.error(`Không đọc được tệp ${file.name}.`);
      }
    }

    if (nextItems.length > 0) {
      setPendingAttachments((prev) => [...prev, ...nextItems]);
    }
  };

  const applyVicoUiAction = (action: any) => {
    if (!action || typeof action !== 'object') return;
    if (action.type === 'update_settings') {
      const osPatch = action.osPatch && typeof action.osPatch === 'object' ? action.osPatch : {};
      const appearancePatch = action.appearancePatch && typeof action.appearancePatch === 'object' ? action.appearancePatch : {};
      if (Object.keys(osPatch).length > 0) {
        useOsStore.getState().updatePreferences(osPatch);
      }
      if (Object.keys(appearancePatch).length > 0) {
        const keyMap: Record<string, string> = {
          theme: 'kiyovn_theme',
          language: 'kiyovn_language',
          formDisplayMode: 'kiyovn_form_display_mode',
          sidebarMenuMode: 'kiyovn_sidebar_menu_mode',
          hoverMode: 'kiyovn_sidebar_hover_mode',
          inlineAccordionMode: 'kiyovn_inline_accordion_mode',
          workspaceTabMode: 'kiyovn_workspace_tab_mode',
          dialogAutoCloseMode: 'kiyovn_dialog_auto_close_mode',
        };
        try {
          for (const [k, v] of Object.entries(appearancePatch)) {
            const storageKey = keyMap[k];
            if (storageKey && v !== undefined && v !== null) {
              localStorage.setItem(storageKey, String(v));
            }
          }
          window.dispatchEvent(new Event('kiyovn-settings-updated'));
        } catch {
          // Ignore storage quota errors
        }
      }
      message.success('Vico đã áp dụng cài đặt giao diện mới.');
      return;
    }
    if (action.type === 'navigate') {
      const targetPath = String(action.path || '/admin/dashboard').trim();
      const targetAppId = String(action.appId || '').trim();
      const store = useOsStore.getState();
      if (store.preferences.shellMode === 'os') {
        const app = (targetAppId ? ADMIN_OS_APPS.find((a) => a.id === targetAppId) : null)
          || findOsAppForPath(targetPath, ADMIN_OS_APPS)
          || ADMIN_OS_APPS[0];
        if (app) {
          store.openApp(app, targetPath);
          return;
        }
      }
      navigate(targetPath);
    }
  };

  const handleSendAgentPrompt = async (overrideText?: string) => {
    const isFromQuickOption = typeof overrideText === 'string';
    const text = (isFromQuickOption ? overrideText : promptInput).trim();
    const attachmentsToSend = isFromQuickOption ? [] : [...pendingAttachments];
    if ((!text && attachmentsToSend.length === 0) || isStreaming) return;
    if (!isFromQuickOption && !attachmentsToSend.length && user?.role==='ADMIN') {
      const page = hrIntent(text);
      if (page) { setHrPage(page); setPromptInput(''); return; }
    }

    const effectiveText = text || 'Hãy phân tích các tệp và ảnh đính kèm sau.';
    let sessionId = activeSessionId;
    if (!sessionId) {
      try {
        const { data } = await aiAgentApi.createSession({
          title: (text || attachmentsToSend[0]?.name || 'Phân tích tệp đính kèm').slice(0, 80),
          connectionId: selectedConnectionId || undefined,
          model: selectedModel || undefined,
          autoFallback,
        });
        sessionId = data.session.id;
        setSessions((prev) => [data.session, ...prev]);
        setActiveSessionId(sessionId);
      } catch (err: any) {
        message.error(err?.response?.data?.message || 'Không tạo được phiên Vico.');
        return;
      }
    }

    const tempUserMsg: AiAgentMessage = {
      id: crypto.randomUUID(),
      sessionId,
      role: 'user',
      content: effectiveText,
      toolCalls: [],
      attachments: attachmentsToSend.map((a) => ({
        name: a.name,
        mimeType: a.mimeType,
        size: a.size,
        previewUrl: a.previewUrl,
      })),
      provider: '',
      model: '',
      tokensUsed: 0,
      createdAt: new Date().toISOString(),
    };
    stickToBottomRef.current = true;
    setMessages((prev) => [...prev, tempUserMsg]);
    if (!isFromQuickOption) {
      setPromptInput('');
      setPendingAttachments([]);
    }
    setIsStreaming(true);
    setLiveStatus('Vico đang khởi động...');
    setLiveToolCalls([]);
    setLiveUiCards([]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const baseURL = String(api.defaults.baseURL || '/api/v1').replace(/\/+$/, '');
      const token = localStorage.getItem('minepanel_token');
      const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'text/event-stream' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`${baseURL}/ai/sessions/${encodeURIComponent(sessionId)}/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: effectiveText,
          attachments: attachmentsToSend,
          connectionId: selectedConnectionId || undefined,
          model: selectedModel || undefined,
          autoFallback,
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => '');
        throw new Error(errText || `HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let receivedTerminalEvent = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const chunk of events) {
          const lines = chunk.split('\n');
          let eventName = 'message';
          let dataStr = '';
          for (const line of lines) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
          }
          if (!dataStr) continue;
          let payload: any = null;
          try {
            payload = JSON.parse(dataStr);
          } catch {
            continue;
          }

          if (eventName === 'status') {
            setLiveStatus(payload.message || 'Đang xử lý...');
          } else if (eventName === 'ui_action') {
            applyVicoUiAction(payload);
          } else if (eventName === 'ui_cards') {
            setLiveUiCards(Array.isArray(payload?.cards) ? payload.cards : []);
          } else if (eventName === 'tool_call_start') {
            setLiveToolCalls((prev) => [...prev, payload]);
          } else if (eventName === 'tool_call_result') {
            setLiveToolCalls((prev) => prev.map((tc) => (tc.id === payload.id ? payload : tc)));
          } else if (eventName === 'assistant_message') {
            receivedTerminalEvent = true;
            setMessages((prev) => [...prev, payload]);
            setLiveToolCalls([]);
            setLiveUiCards([]);
            setLiveStatus('');
            if (payload.sessionTitle) {
              setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, title: payload.sessionTitle } : s)));
            }
            // Refresh learned memories quietly after each turn
            void aiAgentApi.listMemories().then((r) => setMemories(r.data?.memories || [])).catch(() => {});
          } else if (eventName === 'error') {
            receivedTerminalEvent = true;
            message.error(payload.message || 'Vico gặp lỗi.');
            setMessages((prev) => [
              ...prev,
              {
                id: crypto.randomUUID(),
                sessionId,
                role: 'assistant',
                content: `Lỗi thực thi Vico: ${payload.message || 'Không xác định'}`,
                toolCalls: Array.isArray(payload.toolCalls) ? payload.toolCalls : [],
                provider: '',
                model: '',
                tokensUsed: 0,
                createdAt: new Date().toISOString(),
              },
            ]);
            setLiveToolCalls([]);
            setLiveStatus('');
          }
        }
      }

      if (!receivedTerminalEvent) {
        setMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            sessionId,
            role: 'assistant',
            content: 'Kết nối luồng dữ liệu (SSE) bị ngắt giữa chừng; lượt kiểm tra chưa hoàn tất. Vui lòng thử lại để nhận đủ kết quả.',
            toolCalls: [],
            provider: '',
            model: '',
            tokensUsed: 0,
            createdAt: new Date().toISOString(),
          },
        ]);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            sessionId,
            role: 'assistant',
            content: 'Đã dừng lượt kiểm tra theo yêu cầu. Kết quả chưa hoàn tất toàn bộ.',
            toolCalls: [],
            provider: '',
            model: '',
            tokensUsed: 0,
            createdAt: new Date().toISOString(),
          },
        ]);
      } else {
        message.error(err?.message || 'Không kết nối được tới Vico.');
      }
    } finally {
      setIsStreaming(false);
      setLiveStatus('');
      abortRef.current = null;
    }
  };

  const handleCreateMemory = async () => {
    const clean = newMemoryContent.trim();
    if (!clean) {
      message.warning('Nhập nội dung cần Vico ghi nhớ.');
      return;
    }
    setMemorySubmitting(true);
    try {
      await aiAgentApi.createMemory({ category: newMemoryCategory, content: clean });
      setNewMemoryContent('');
      const r = await aiAgentApi.listMemories();
      setMemories(r.data?.memories || []);
      message.success('Đã lưu vào trí nhớ dài hạn của Vico.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được trí nhớ.');
    } finally {
      setMemorySubmitting(false);
    }
  };

  const handleDeleteMemory = async (id: string) => {
    try {
      await aiAgentApi.deleteMemory(id);
      setMemories((prev) => prev.filter((m) => m.id !== id));
      message.success('Đã xóa mục trí nhớ.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không xóa được mục trí nhớ.');
    }
  };

  const memoryCategoryLabels: Record<string, string> = {
    preference: 'Sở thích làm việc',
    business_rule: 'Quy tắc nghiệp vụ',
    entity_fact: 'Thông tin đối tượng',
    workflow: 'Quy trình',
    correction: 'Bài học đã sửa',
  };

  const memoryColumns = [
    {
      title: 'Phân loại',
      key: 'category',
      width: 170,
      render: (_: any, row: AiAgentMemory) => (
        <Tag color={row.category === 'correction' ? 'warning' : row.category === 'preference' ? 'blue' : 'cyan'}>
          {memoryCategoryLabels[row.category] || row.category}
        </Tag>
      ),
    },
    {
      title: 'Nội dung Vico đã ghi nhớ',
      dataIndex: 'content',
      key: 'content',
    },
    {
      title: 'Số lần áp dụng',
      key: 'useCount',
      width: 130,
      render: (_: any, row: AiAgentMemory) => (
        <span style={{ color: 'var(--text-secondary, #475569)' }}>{`${row.useCount || 0} lượt`}</span>
      ),
    },
    {
      title: 'Cập nhật',
      key: 'updatedAt',
      width: 150,
      render: (_: any, row: AiAgentMemory) => (
        <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 12.5 }}>
          {row.updatedAt ? String(row.updatedAt).slice(0, 10) : ''}
        </span>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 90,
      render: (_: any, row: AiAgentMemory) => (
        <Button danger icon={<DeleteOutlined />} onClick={() => void handleDeleteMemory(row.id)} />
      ),
    },
  ];

  const handleCreateMcpKey = async () => {
    try {
      const { data } = await aiAgentApi.createMcpKey(newKeyName.trim() || 'MCP Client Key');
      setCreatedRawKey(data.key.apiKey);
      setNewKeyName('');
      message.success('Đã tạo khóa MCP API Key mới.');
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tạo được khóa MCP.');
    }
  };

  const handleRevokeMcpKey = async (id: string) => {
    try {
      await aiAgentApi.revokeMcpKey(id);
      message.success('Đã thu hồi khóa MCP.');
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thu hồi được khóa MCP.');
    }
  };

  const handleRunTestTool = async () => {
    if (!testToolModal) return;
    let parsedArgs: Record<string, unknown> = {};
    try {
      parsedArgs = testToolArgsText.trim() ? JSON.parse(testToolArgsText) : {};
    } catch {
      message.error('Tham số JSON không hợp lệ.');
      return;
    }
    setTestToolRunning(true);
    try {
      const { data } = await aiAgentApi.executeMcpTool(testToolModal.name, parsedArgs);
      setTestToolResult(data);
    } catch (err: any) {
      setTestToolResult({ ok: false, error: err?.response?.data?.message || 'Chạy thử tool thất bại.' });
    } finally {
      setTestToolRunning(false);
    }
  };

  const copyText = (txt: string, label: string) => {
    void navigator.clipboard?.writeText(txt).then(() => message.success(`Đã sao chép ${label}.`));
  };

  const connectionColumns = [
    {
      title: 'Tên kết nối',
      key: 'name',
      render: (_: any, row: AiProviderConnection) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ color: 'var(--text-primary, #0F172A)' }}>{row.name}</span>
          {row.email ? <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{row.email}</span> : null}
        </div>
      ),
    },
    {
      title: 'Nhà cung cấp',
      key: 'provider',
      render: (_: any, row: AiProviderConnection) => (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <BrandLogoBadge brand={row.provider || row.providerName} size={20} />
          <span>{row.providerName}</span>
          <Tag color={row.authType === 'apikey' ? 'default' : 'cyan'}>
            {row.authType === 'oauth' ? 'OAuth' : row.authType === 'device_code' ? 'Device Code' : 'API Key'}
          </Tag>
        </div>
      ),
    },
    {
      title: 'Model mặc định',
      key: 'defaultModel',
      width: 280,
      render: (_: any, row: AiProviderConnection) => {
        const spec = providers.find((p) => p.id === row.provider);
        const merged = Array.from(
          new Map(
            [
              ...(row.models || []),
              ...(spec?.models || []),
              ...(row.defaultModel ? [{ id: row.defaultModel, name: row.defaultModel }] : []),
            ].map((m) => [m.id, { value: m.id, label: m.name === m.id ? m.id : `${m.name} (${m.id})` }]),
          ).values(),
        );
        return (
          <Select
            showSearch
            optionFilterProp="label"
            style={{ width: 260 }}
            value={row.defaultModel || undefined}
            placeholder="Chọn model"
            onChange={(val: string) => void handleInlineConnectionModelChange(row, String(val || ''))}
            options={merged}
          />
        );
      },
    },
    {
      title: 'Ưu tiên và Lượt dùng',
      key: 'priority',
      render: (_: any, row: AiProviderConnection) => (
        <span style={{ color: 'var(--text-secondary, #475569)' }}>{`#${row.priority} - ${row.usageCount} lượt`}</span>
      ),
    },
    {
      title: 'Trạng thái',
      key: 'status',
      render: (_: any, row: AiProviderConnection) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Tag color={row.status === 'active' ? 'success' : row.status === 'expired' ? 'warning' : 'default'}>
            {row.status === 'active' ? 'Đang hoạt động' : row.status === 'expired' ? 'Hết hạn token' : 'Đang tắt'}
          </Tag>
          {row.lastError ? (
            <span title={row.lastError} style={{ fontSize: 12, color: '#DC2626', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {row.lastError}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      render: (_: any, row: AiProviderConnection) => (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'nowrap' }}>
          <Button icon={<PlayCircleOutlined />} onClick={() => void handleTestConnection(row)}>Kiểm tra</Button>
          <Button icon={<ReloadOutlined />} onClick={() => void handleDiscoverModels(row)}>Tải model</Button>
          <Button icon={<EditOutlined />} onClick={() => openEditConnectionModal(row)}>Sửa</Button>
          <Button onClick={() => void handleToggleConnectionStatus(row)}>
            {row.status === 'disabled' ? 'Bật' : 'Tắt'}
          </Button>
          <Button danger icon={<DeleteOutlined />} onClick={() => void handleDeleteConnection(row)} />
        </div>
      ),
    },
  ];

  const mcpCategoryLabels: Record<string, string> = {
    system: 'Hệ thống',
    ui_settings: 'Giao diện Web và OS',
    universal: 'Toàn quyền API',
    finance: 'Tài chính',
    'Tài chính': 'Tài chính nâng cao',
    hr: 'Nhân sự',
    business: 'Doanh nghiệp',
    social_insurance: 'BHXH',
    attendance: 'Chấm công',
    crm: 'Khách hàng và Đối tác',
    assets: 'Tài sản',
    workflows: 'Quy trình',
    services: 'Phòng họp và Dịch vụ',
    documents: 'Tài liệu và Thư mục',
    tickets: 'Ticket và Sự cố',
    tasks: 'Công việc và Kế hoạch',
    notifications: 'Thông báo và Email',
    admin: 'Quản trị và Chữ ký số',
  };

  const filteredMcpTools = useMemo(() => {
    const q = mcpToolSearch.trim().toLowerCase();
    return mcpTools.filter((t) => {
      if (mcpToolCategory !== 'all' && t.category !== mcpToolCategory) return false;
      if (q) {
        const hay = `${t.name} ${t.label} ${t.description} ${mcpCategoryLabels[t.category] || t.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mcpTools, mcpToolSearch, mcpToolCategory]);

  const mcpToolColumns = [
    {
      title: 'Công cụ MCP',
      key: 'name',
      width: 260,
      render: (_: any, row: AiMcpToolDescriptor) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ color: 'var(--text-primary, #0F172A)' }}>{row.label}</span>
          <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', fontFamily: 'monospace' }}>{row.name}</span>
        </div>
      ),
    },
    {
      title: 'Phân hệ',
      key: 'category',
      width: 170,
      render: (_: any, row: AiMcpToolDescriptor) => <Tag color="cyan">{mcpCategoryLabels[row.category] || row.category}</Tag>,
    },
    {
      title: 'Mô tả chức năng',
      dataIndex: 'description',
      key: 'description',
    },
    {
      title: 'Thao tác',
      key: 'run',
      width: 145,
      render: (_: any, row: AiMcpToolDescriptor) => (
        <Button
          icon={<PlayCircleOutlined />}
          onClick={() => {
            setTestToolModal(row);
            setTestToolArgsText('{}');
            setTestToolResult(null);
          }}
        >
          Chạy thử
        </Button>
      ),
    },
  ];

  const mcpClientConfigSample = JSON.stringify(
    {
      mcpServers: {
        'kiyovn-erp': {
          url: fullMcpUrl,
          headers: {
            Authorization: `Bearer ${createdRawKey || 'YOUR_KIYO_MCP_API_KEY'}`,
          },
        },
      },
    },
    null,
    2,
  );

  const vicoStarterPrompts = [
    {
      text: 'Còn gì chưa làm?',
      icon: <BulbOutlined style={{ fontSize: 18, color: '#009688' }} />,
      bg: '#E0F2F1',
    },
    {
      text: 'Kho có gì sai?',
      icon: <BarChartOutlined style={{ fontSize: 18, color: '#D97706' }} />,
      bg: '#FFFBEB',
    },
    {
      text: 'Kiểm tra thu chi',
      icon: <BankOutlined style={{ fontSize: 18, color: '#2563EB' }} />,
      bg: '#EFF6FF',
    },
    {
      text: 'Việc gấp hôm nay',
      icon: <FileTextOutlined style={{ fontSize: 18, color: '#7C3AED' }} />,
      bg: '#F5F3FF',
    },
  ];

  const formatSessionTitle = (rawTitle?: string) => {
    const clean = String(rawTitle || '').trim();
    if (!clean || clean === 'Hội thoại AI Agent mới') return 'Hội thoại Vico mới';
    return clean;
  };

  return (
    <div className="kiyovn-vico-shell">
      {/* Slim Left-Aligned Tab Bar + Phase 8 Quick Proactive Audit Actions */}
      <div className="kiyovn-vico-topbar" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div className="kiyovn-vico-tab-group" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'agent'}
            className={`kiyovn-vico-tab-btn ${activeTab === 'agent' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('agent')}
          >
            <MessageOutlined style={{ fontSize: 15 }} />
            <span>Trò chuyện</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'memory'}
            className={`kiyovn-vico-tab-btn ${activeTab === 'memory' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('memory')}
          >
            <BulbOutlined style={{ fontSize: 15 }} />
            <span>Trí nhớ</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'connections'}
            className={`kiyovn-vico-tab-btn ${activeTab === 'connections' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('connections')}
          >
            <LinkOutlined style={{ fontSize: 15 }} />
            <span>Kết nối</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'mcp'}
            className={`kiyovn-vico-tab-btn ${activeTab === 'mcp' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('mcp')}
          >
            <ApiOutlined style={{ fontSize: 15 }} />
            <span>MCP Server</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {user?.role==='ADMIN' && <Button onClick={()=>setHrPage('calculate')}>Nhân sự</Button>}
          <Button
            disabled={isStreaming}
            onClick={() => {
              setActiveTab('agent');
              void handleSendAgentPrompt('Kiểm tra toàn bộ');
            }}
          >
            Kiểm tra toàn bộ
          </Button>
          <Button
            disabled={isStreaming}
            onClick={() => {
              setActiveTab('agent');
              void handleSendAgentPrompt('Việc cần xử lý');
            }}
          >
            Việc cần xử lý
          </Button>
          <Button
            disabled={isStreaming}
            onClick={() => {
              setActiveTab('agent');
              void handleSendAgentPrompt('Lần kiểm tra trước');
            }}
          >
            Lần kiểm tra trước
          </Button>
          {isStreaming && (
            <Button
              danger
              icon={<StopOutlined />}
              onClick={() => abortRef.current?.abort()}
            >
              Dừng kiểm tra
            </Button>
          )}
        </div>
      </div>

      {user?.role==='ADMIN' && hrPage && <HrWorkspace page={hrPage} change={setHrPage}/>}
      {/* TAB 1: VICO CODEX / CHAT WORKSPACE */}
      {activeTab === 'agent' && (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden', position: 'relative' }}>
          {/* Clean Codex-style Left Sidebar */}
          <div className={`kiyovn-vico-sidebar${mobileVicoSidebarOpen ? ' is-mobile-open' : ''}`}>
            <div style={{ padding: '12px 10px 8px' }}>
              <Button
                type="primary"
                icon={<PlusOutlined style={{ fontSize: 15 }} />}
                style={{ backgroundColor: '#009688', borderColor: '#009688', width: '100%' }}
                onClick={() => {
                  setMobileVicoSidebarOpen(false);
                  void handleCreateSession();
                }}
              >
                Hội thoại mới
              </Button>
            </div>

            <div style={{ padding: '4px 12px 6px', fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
              Gần đây
            </div>

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 8px 12px', display: 'flex', flexDirection: 'column', gap: 2 }}>
              {sessions.length === 0 ? (
                <span style={{ fontSize: 13, color: 'var(--text-muted, #94A3B8)', padding: '6px 8px' }}>
                  Chưa có hội thoại nào.
                </span>
              ) : (
                sessions.map((s) => {
                  const isAct = s.id === activeSessionId;
                  const displayTitle = formatSessionTitle(s.title);
                  return (
                    <div
                      key={s.id}
                      className={`kiyovn-vico-session-item${isAct ? ' is-active' : ''}`}
                      onClick={() => {
                        setActiveSessionId(s.id);
                        setMobileVicoSidebarOpen(false);
                      }}
                      title={displayTitle}
                    >
                      <MessageOutlined style={{ fontSize: 14, opacity: isAct ? 1 : 0.55, flexShrink: 0 }} />
                      <span style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                        {displayTitle}
                      </span>
                      <button
                        type="button"
                        aria-label="Xóa hội thoại"
                        title="Xóa hội thoại"
                        className="kiyovn-vico-session-del"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteSession(s.id);
                        }}
                      >
                        <DeleteOutlined style={{ fontSize: 15 }} />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Pane: Centered Codex/Chat Stream + Floating Bottom Composer */}
          <div
            onDragOver={(e) => { e.preventDefault(); setIsDraggingFile(true); }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingFile(false);
              if (e.dataTransfer?.files?.length) {
                void handleAttachFiles(e.dataTransfer.files);
              }
            }}
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              background: 'var(--bg-surface, #FFFFFF)',
              outline: isDraggingFile ? '2px dashed #009688' : 'none',
              outlineOffset: -6,
            }}
          >
            {connections.filter((c) => c.status === 'active').length === 0 && (
              <div style={{ padding: '10px 12px 0', width: '100%', boxSizing: 'border-box' }}>
                <Alert
                  type="warning"
                  showIcon
                  message="Chưa có kết nối nào đang hoạt động"
                  description="Chuyển sang thẻ Kết nối để đăng nhập Codex, Claude, Google Gemini, GitHub Copilot hoặc nhập API Key."
                />
              </div>
            )}

            {/* Scrollable Messages Viewport (Full Width Edge-to-Edge, Newest-First Bottom-Pinned) */}
            <div
              ref={chatScrollRef}
              onScroll={handleChatScroll}
              className="kiyovn-ai-chat-scroll"
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: 'auto',
                padding: '14px 12px 10px',
              }}
            >
              <div
                style={{
                  width: '100%',
                  minHeight: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: messages.length === 0 && !isStreaming ? 'center' : 'flex-end',
                  gap: 16,
                }}
              >
                {loadingMessages && messages.length === 0 ? (
                  <div style={{ margin: 'auto', display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
                    <LoadingOutlined style={{ color: '#009688' }} />
                    <span>Đang tải hội thoại...</span>
                  </div>
                ) : messages.length === 0 && !isStreaming ? (
                  <div style={{ margin: 'auto', width: '100%', maxWidth: 620, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, padding: '12px 0' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
                      <img src={publicAsset('/os-icons/kiyo-ai.svg')} alt="Vico" style={{ width: 56, height: 56, objectFit: 'contain' }} />
                      <span style={{ fontSize: 22, color: 'var(--text-primary, #0F172A)' }}>Vico sẵn sàng</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 10, width: '100%' }}>
                      {vicoStarterPrompts.map((item) => (
                        <button
                          key={item.text}
                          type="button"
                          className="kiyovn-vico-starter-chip"
                          onClick={() => void handleSendAgentPrompt(item.text)}
                        >
                          <span
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: 9,
                              background: item.bg,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            {item.icon}
                          </span>
                          <span style={{ flex: 1 }}>{item.text}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    {hiddenOlderCount > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: 4 }}>
                        <Button onClick={handleLoadOlderMessages}>
                          Tải thêm tin nhắn cũ hơn
                        </Button>
                      </div>
                    )}
                    {visibleMessages.map((msg, visIdx) => {
                      const originalIdx = messages.length - visibleMessages.length + visIdx;
                      const visibleToolCalls = Array.isArray(msg.toolCalls)
                        ? msg.toolCalls.filter((tc) => tc.name !== 'ui_ask_user')
                        : [];
                      const qPrompt = msg.role === 'assistant' ? extractQuestionPrompt(msg) : null;
                      const hasFollowupReply = messages.slice(originalIdx + 1).some((m) => m.role === 'user');
                      const hasTextOrFiles = Boolean(msg.content?.trim()) || (Array.isArray(msg.attachments) && msg.attachments.length > 0);

                      if (msg.role === 'user') {
                        return (
                          <div
                            key={msg.id}
                            style={{
                              display: 'flex',
                              justifyContent: 'flex-end',
                            }}
                          >
                            <div
                              style={{
                                padding: '10px 15px',
                                borderRadius: '16px 16px 4px 16px',
                                background: '#009688',
                                color: '#FFFFFF',
                                maxWidth: '78%',
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word',
                                fontSize: 14,
                                lineHeight: 1.55,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 8,
                              }}
                            >
                              {Array.isArray(msg.attachments) && msg.attachments.length > 0 && (
                                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                  {msg.attachments.map((att, aIdx) =>
                                    att.previewUrl ? (
                                      <img
                                        key={`${att.name}-${aIdx}`}
                                        src={att.previewUrl}
                                        alt={att.name}
                                        style={{
                                          maxWidth: 180,
                                          maxHeight: 140,
                                          borderRadius: 8,
                                          objectFit: 'cover',
                                        }}
                                      />
                                    ) : (
                                      <span
                                        key={`${att.name}-${aIdx}`}
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 6,
                                          padding: '4px 8px',
                                          borderRadius: 6,
                                          background: 'rgba(255,255,255,0.18)',
                                          fontSize: 12,
                                        }}
                                      >
                                        <FileTextOutlined />
                                        <span>{att.name}</span>
                                      </span>
                                    ),
                                  )}
                                </div>
                              )}
                              <div>{msg.content}</div>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={msg.id}
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: 12,
                            width: '100%',
                          }}
                        >
                          <img
                            src={publicAsset('/os-icons/kiyo-ai.svg')}
                            alt="Vico"
                            style={{ width: 26, height: 26, objectFit: 'contain', flexShrink: 0, marginTop: 2 }}
                          />
                          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                            {visibleToolCalls.length > 0 && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                {visibleToolCalls.map((tc) => (
                                  <ToolCallCard key={tc.id} call={tc} />
                                ))}
                              </div>
                            )}
                            {visibleToolCalls
                              .filter((tc) => tc.name === 'erp_review_workspace' && tc.status === 'success' && tc.result?.groups)
                              .map((tc) => (
                                <WorkspaceReviewCard
                                  key={`review-${tc.id}`}
                                  review={tc.result}
                                  canCreateAsset={user?.role === 'ADMIN'}
                                  onOpenRoute={(route) => navigate(route)}
                                />
                              ))}
                            {Array.isArray(msg.uiCards) && msg.uiCards.length > 0 && (
                              <VicoInteractiveCardDeck
                                cards={msg.uiCards as VicoUiCard[]}
                                canWrite={user?.role === 'ADMIN' || Boolean(user?.delegatedPermissions?.finance?.edit)}
                                onOpenRoute={(route) => navigate(route)}
                              />
                            )}
                            {hasTextOrFiles && (
                              <div
                                style={{
                                  color: 'var(--text-primary, #0F172A)',
                                  wordBreak: 'break-word',
                                  fontSize: 14,
                                  lineHeight: 1.6,
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: 8,
                                }}
                              >
                                <AiMarkdown content={msg.content} />
                              </div>
                            )}
                            {qPrompt && (
                              <QuestionMenuCard
                                prompt={qPrompt}
                                disabled={isStreaming}
                                answered={hasFollowupReply}
                                onSelect={(answerText) => void handleSendAgentPrompt(answerText)}
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </>
                )}

                {/* Live streaming Tool Calls & status */}
                {isStreaming && (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, width: '100%' }}>
                    <img
                      src={publicAsset('/os-icons/kiyo-ai.svg')}
                      alt="Vico"
                      style={{ width: 26, height: 26, objectFit: 'contain', flexShrink: 0, marginTop: 2 }}
                    />
                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {liveToolCalls.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {liveToolCalls.map((tc) => (
                            <ToolCallCard key={tc.id} call={tc} />
                          ))}
                        </div>
                      )}
                      {liveUiCards.length > 0 && (
                        <VicoInteractiveCardDeck
                          cards={liveUiCards}
                          canWrite={user?.role === 'ADMIN' || Boolean(user?.delegatedPermissions?.finance?.edit)}
                          onOpenRoute={(route) => navigate(route)}
                        />
                      )}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#009688' }}>
                        <LoadingOutlined />
                        <span>{liveStatus || 'Vico đang xử lý...'}</span>
                      </div>
                    </div>
                  </div>
                )}
                <div ref={chatBottomRef} />
              </div>
            </div>

            {/* Unified Full-Width Floating Composer Card */}
            <div style={{ padding: '6px 12px 12px', flexShrink: 0 }}>
              <div style={{ width: '100%' }}>
                <div className="kiyovn-vico-composer">
                  {pendingAttachments.length > 0 && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      {pendingAttachments.map((att, idx) => (
                        <div
                          key={`${att.name}-${idx}`}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '4px 8px',
                            borderRadius: 6,
                            border: '1px solid var(--border-color, #E2E8F0)',
                            background: 'var(--bg-subtle, #F8FAFC)',
                            fontSize: 12,
                            color: 'var(--text-secondary, #475569)',
                          }}
                        >
                          {att.previewUrl ? (
                            <img
                              src={att.previewUrl}
                              alt={att.name}
                              style={{ width: 22, height: 22, borderRadius: 4, objectFit: 'cover' }}
                            />
                          ) : (
                            <FileTextOutlined style={{ color: '#009688' }} />
                          )}
                          <span style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {att.name}
                          </span>
                          <span style={{ color: '#94A3B8' }}>{formatFileSize(att.size)}</span>
                          <CloseOutlined
                            style={{ cursor: 'pointer', color: 'var(--text-muted, #64748B)', fontSize: 11 }}
                            onClick={() => setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  <Input.TextArea
                    rows={2}
                    placeholder="Hỏi Vico bất kỳ điều gì, kéo thả hoặc dán ảnh/tệp..."
                    value={promptInput}
                    onChange={(e: any) => setPromptInput(e.target.value)}
                    onPaste={(e: any) => {
                      const items = Array.from(e.clipboardData?.items || []) as DataTransferItem[];
                      const files: File[] = [];
                      for (const item of items) {
                        if (item.kind === 'file') {
                          const f = item.getAsFile();
                          if (f) files.push(f);
                        }
                      }
                      if (files.length > 0) {
                        void handleAttachFiles(files);
                      }
                    }}
                    onKeyDown={(e: any) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendAgentPrompt();
                      }
                    }}
                  />

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1, minWidth: 0 }}>
                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        accept="*"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          if (e.target.files?.length) {
                            void handleAttachFiles(e.target.files);
                          }
                          e.target.value = '';
                        }}
                      />
                      <Button
                        aria-label="Đính kèm ảnh hoặc tệp bất kỳ"
                        title="Tải ảnh, Excel, PDF hoặc tệp bất kỳ"
                        icon={<PaperClipOutlined style={{ fontSize: 17 }} />}
                        disabled={isStreaming}
                        onClick={() => fileInputRef.current?.click()}
                      />
                      <Select
                        aria-label="Menu chọn tất cả model Vico"
                        showSearch
                        optionFilterProp="label"
                        placeholder="Chọn model..."
                        style={{ width: 260, maxWidth: '100%' }}
                        value={selectedUnifiedModelValue}
                        onChange={handleSelectUnifiedModel}
                        options={allAvailableModelOptions}
                      />
                      <Select
                        style={{ width: 175 }}
                        value={autoFallback ? 'on' : 'off'}
                        onChange={(v: string) => setAutoFallback(v === 'on')}
                        options={[
                          { value: 'on', label: 'Tự động dự phòng' },
                          { value: 'off', label: 'Chỉ tài khoản chọn' },
                        ]}
                      />
                    </div>

                    {isStreaming ? (
                      <Button danger icon={<StopOutlined style={{ fontSize: 16 }} />} onClick={() => abortRef.current?.abort()}>
                        Dừng
                      </Button>
                    ) : (
                      <Button
                        type="primary"
                        icon={<SendOutlined style={{ fontSize: 16 }} />}
                        style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                        onClick={() => void handleSendAgentPrompt()}
                      >
                        Gửi
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LONG-TERM SELF-LEARNING MEMORY */}
      {activeTab === 'memory' && (
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <Select
              value={newMemoryCategory}
              onChange={(v: string) => setNewMemoryCategory(String(v || 'business_rule'))}
              style={{ width: 200 }}
              options={[
                { value: 'business_rule', label: 'Quy tắc nghiệp vụ' },
                { value: 'preference', label: 'Sở thích làm việc' },
                { value: 'entity_fact', label: 'Thông tin đối tượng' },
                { value: 'workflow', label: 'Quy trình ưu tiên' },
                { value: 'correction', label: 'Bài học đã sửa' },
              ]}
            />
            <Input
              placeholder="Dạy Vico quy tắc mới (VD: Các khoản mua linh kiện X99 là máy chủ phòng IT, luôn hỏi chọn trước khi thêm)..."
              value={newMemoryContent}
              onChange={(e) => setNewMemoryContent(e.target.value)}
              onPressEnter={() => void handleCreateMemory()}
              style={{ flex: '1 1 200px', minWidth: 0, maxWidth: '100%' }}
            />
            <Button
              type="primary"
              icon={<PlusOutlined />}
              loading={memorySubmitting}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void handleCreateMemory()}
            >
              Thêm trí nhớ
            </Button>
          </div>

          <KTable
            rowKey="id"
            loading={loadingInit}
            dataSource={memories}
            columns={memoryColumns}
            locale={{ emptyText: 'Vico chưa lưu mục trí nhớ nào. Càng trò chuyện hoặc dặn quy tắc, Vico sẽ tự động học và ghi nhớ tại đây.' }}
            disableCache
          />
        </div>
      )}

      {/* TAB 3: MULTI-AI CONNECTIONS */}
      {activeTab === 'connections' && (
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button type="primary" style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => openAddConnectionModal('codex')}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <BrandLogoBadge brand="openai" size={18} />
                  <span>Đăng nhập Codex / ChatGPT</span>
                </span>
              </Button>
              <Button onClick={() => openAddConnectionModal('github')}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <BrandLogoBadge brand="copilot" size={18} />
                  <span>Đăng nhập GitHub Copilot</span>
                </span>
              </Button>
              <Button onClick={() => openAddConnectionModal('openrouter')}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <BrandLogoBadge brand="openrouter" size={18} />
                  <span>Đăng nhập OpenRouter</span>
                </span>
              </Button>
              <Button onClick={() => openAddConnectionModal('antigravity')}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <BrandLogoBadge brand="google" size={18} />
                  <span>Đăng nhập Google Gemini</span>
                </span>
              </Button>
              <Button onClick={() => openAddConnectionModal('claude')}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <BrandLogoBadge brand="claude" size={18} />
                  <span>Kết nối Claude / API Key</span>
                </span>
              </Button>
            </div>
          </div>

          <KTable
            rowKey="id"
            loading={loadingInit}
            dataSource={connections}
            columns={connectionColumns}
            locale={{ emptyText: 'Chưa có tài khoản AI nào. Hãy bấm nút phía trên để đăng nhập Codex, Claude, Antigravity, GitHub Copilot hoặc thêm API Key.' }}
            disableCache
          />
        </div>
      )}

      {/* TAB 3: FULL-ERP MCP SERVER */}
      {activeTab === 'mcp' && (
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <span style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>Thông tin kết nối MCP Server (JSON-RPC 2.0)</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Input readOnly value={fullMcpUrl} style={{ maxWidth: 460 }} />
              <Button icon={<CopyOutlined />} onClick={() => copyText(fullMcpUrl, 'MCP Endpoint')}>
                Sao chép Endpoint
              </Button>
              <Input
                placeholder="Tên khóa MCP (VD: Claude Desktop, Antigravity)"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                style={{ width: 280 }}
              />
              <Button type="primary" icon={<KeyOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleCreateMcpKey()}>
                Tạo MCP API Key
              </Button>
            </div>

            {createdRawKey && (
              <Alert
                type="success"
                showIcon
                message="Khóa MCP API Key mới (chỉ hiển thị 1 lần, hãy sao chép ngay)"
                description={
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
                    <code style={{ fontFamily: 'monospace', fontSize: 13 }}>{createdRawKey}</code>
                    <Button icon={<CopyOutlined />} onClick={() => copyText(createdRawKey, 'MCP API Key')}>
                      Sao chép Key
                    </Button>
                  </div>
                }
              />
            )}

            {mcpKeys.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Danh sách khóa MCP đang hoạt động</span>
                {mcpKeys.map((k) => (
                  <div key={k.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6 }}>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                      <span>{k.name}</span>
                      <code style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{k.keyPrefix}</code>
                    </div>
                    <Button danger icon={<DeleteOutlined />} onClick={() => void handleRevokeMcpKey(k.id)}>
                      Thu hồi
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Cấu hình mẫu cho Claude Desktop, Antigravity, Cursor, Codex CLI</span>
                <Button icon={<CopyOutlined />} onClick={() => copyText(mcpClientConfigSample, 'cấu hình MCP JSON')}>
                  Sao chép JSON
                </Button>
              </div>
              <pre style={{ margin: 0, padding: 10, borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)', background: 'var(--bg-surface, #FFFFFF)', fontSize: 12, fontFamily: 'monospace', overflowX: 'auto' }}>
                {mcpClientConfigSample}
              </pre>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Input
                placeholder="Tìm công cụ MCP theo tên, phân hệ, mô tả..."
                value={mcpToolSearch}
                onChange={(e) => setMcpToolSearch(e.target.value)}
                allowClear
                style={{ width: 'min(320px, 100%)', maxWidth: '100%' }}
              />
              <Select
                showSearch
                optionFilterProp="label"
                value={mcpToolCategory}
                onChange={(v: string) => setMcpToolCategory(String(v || 'all'))}
                style={{ width: 230 }}
                options={[
                  { value: 'all', label: 'Tất cả phân hệ' },
                  ...Object.entries(mcpCategoryLabels).map(([k, label]) => ({
                    value: k,
                    label: label,
                  })),
                ]}
              />
            </div>
            <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
              {`Đang hiển thị ${filteredMcpTools.length} / ${mcpTools.length} công cụ MCP`}
            </span>
          </div>

          <KTable
            rowKey="name"
            loading={loadingInit}
            dataSource={filteredMcpTools}
            columns={mcpToolColumns}
            disableCache
          />
        </div>
      )}

      {/* MODAL: ADD / EDIT AI CONNECTION */}
      <Modal
        title={editingConn ? `Cập nhật kết nối AI - ${editingConn.name}` : 'Thêm kết nối AI'}
        open={connModalOpen}
        confirmLoading={connSubmitting}
        onCancel={() => { stopDevicePolling(); setConnModalOpen(false); }}
        width={760}
        footer={
          (formAuthType === 'oauth' || formAuthType === 'device_code') && !editingConn ? (
            <Button onClick={() => { stopDevicePolling(); setConnModalOpen(false); }}>Đóng</Button>
          ) : (
            <>
              <Button onClick={() => setConnModalOpen(false)}>Hủy</Button>
              <Button
                type="primary"
                loading={connSubmitting}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => void handleSaveConnection()}
              >
                {editingConn ? 'Lưu thay đổi' : 'Lưu kết nối AI'}
              </Button>
            </>
          )
        }
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(220px, 1fr))', gap: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Nhà cung cấp AI</span>
            <Select
              showSearch
              optionFilterProp="label"
              disabled={Boolean(editingConn)}
              value={formProvider}
              onChange={handleProviderChange}
              options={providers.map((p) => ({ value: p.id, label: p.name }))}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Phương thức đăng nhập</span>
            <Select
              disabled={Boolean(editingConn)}
              value={formAuthType}
              onChange={(v: any) => { setFormAuthType(v); setOauthWaiting(null); setDeviceAuth(null); stopDevicePolling(); }}
              options={(selectedProviderSpec?.authTypes || ['apikey']).map((t) => ({
                value: t,
                label: t === 'oauth'
                  ? 'Đăng nhập trực tiếp qua tên miền web'
                  : t === 'device_code'
                    ? 'Đăng nhập trực tiếp bằng mã thiết bị'
                    : 'Dùng API Key',
              }))}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tên hiển thị tài khoản</span>
            <Input
              placeholder={selectedProviderSpec?.name || 'Tên kết nối'}
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Model mặc định</span>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder={selectedProviderSpec?.defaultModel || 'Chọn model'}
              value={formModel || undefined}
              onChange={(v: string) => setFormModel(String(v || ''))}
              options={Array.from(
                new Map(
                  [
                    ...(editingConn?.models || []),
                    ...(selectedProviderSpec?.models || []),
                    ...(formProvider === 'custom' ? providers.flatMap((p) => p.models || []) : []),
                    ...(formModel ? [{ id: formModel, name: formModel }] : []),
                  ].map((m) => [m.id, { value: m.id, label: m.name === m.id ? m.id : `${m.name} (${m.id})` }]),
                ).values(),
              )}
            />
          </div>

          {(formAuthType === 'apikey' || editingConn) && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Base URL</span>
                <Input
                  placeholder={selectedProviderSpec?.baseUrl || 'https://api.openai.com/v1'}
                  value={formBaseUrl}
                  onChange={(e) => setFormBaseUrl(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Độ ưu tiên dự phòng</span>
                <Input
                  placeholder="100"
                  value={formPriority}
                  onChange={(e) => setFormPriority(e.target.value)}
                />
              </div>
              <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                  API Key
                </span>
                <Input
                  autoComplete="off"
                  placeholder="Nhập API Key..."
                  value={formApiKey}
                  onChange={(e) => setFormApiKey(e.target.value)}
                />
              </div>
            </>
          )}

          {formAuthType === 'oauth' && !editingConn && (
            <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {formProvider === 'antigravity' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Google OAuth Client ID (bỏ trống để dùng cấu hình hệ thống)</span>
                    <Input autoComplete="off" placeholder="Client ID" value={formOAuthClientId} onChange={(e) => setFormOAuthClientId(e.target.value)} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Google OAuth Client Secret</span>
                    <Input autoComplete="off" placeholder="Client Secret" value={formOAuthClientSecret} onChange={(e) => setFormOAuthClientSecret(e.target.value)} />
                  </div>
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Button type="primary" style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleStartDomainOAuth()}>
                  Mở tab đăng nhập trực tiếp
                </Button>
                {oauthWaiting && <Tag color="processing">Đang chờ hoàn tất đăng nhập ở tab mới...</Tag>}
              </div>
              <Alert
                type="info"
                showIcon
                message={`Callback trực tiếp về đúng tên miền: ${typeof window !== 'undefined' ? `${window.location.origin}/api/v1/ai/oauth/callback` : '/api/v1/ai/oauth/callback'}`}
                description="Sau khi bấm đồng ý ở tab mới, hệ thống tự động nhận kết quả, đóng tab và lưu kết nối mà không cần sao chép hay dán đường dẫn."
              />
            </div>
          )}

          {formAuthType === 'device_code' && !editingConn && (
            <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Button
                type="primary"
                style={{ backgroundColor: '#009688', borderColor: '#009688', alignSelf: 'flex-start' }}
                onClick={() => void handleStartDeviceLogin()}
              >
                {formProvider === 'codex' ? 'Mở tab đăng nhập OpenAI Codex / ChatGPT' : 'Mở tab đăng nhập GitHub Copilot'}
              </Button>
              {deviceAuth && (
                <Alert
                  type="info"
                  showIcon
                  message={`Mã xác nhận đăng nhập: ${deviceAuth.userCode}`}
                  description={
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
                      <span>Nhập mã xác nhận trên vào cửa sổ đăng nhập vừa mở và bấm Tiếp tục. Hệ thống sẽ tự động kết nối và đóng cửa sổ.</span>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                        <Button
                          onClick={() => {
                            const p = openCenteredAuthPopup();
                            if (p) p.location.href = deviceAuth.verificationUriComplete;
                          }}
                        >
                          Mở lại cửa sổ đăng nhập
                        </Button>
                        {devicePolling && <Tag color="processing">Đang chờ bạn xác nhận đăng nhập...</Tag>}
                      </div>
                    </div>
                  }
                />
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* MODAL: RUN MCP TOOL TEST */}
      <Modal
        title={testToolModal ? `Chạy thử MCP Tool - ${testToolModal.name}` : 'Chạy thử MCP Tool'}
        open={Boolean(testToolModal)}
        confirmLoading={testToolRunning}
        onCancel={() => setTestToolModal(null)}
        width={720}
        footer={
          <>
            <Button onClick={() => setTestToolModal(null)}>Đóng</Button>
            <Button
              type="primary"
              icon={<PlayCircleOutlined />}
              loading={testToolRunning}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void handleRunTestTool()}
            >
              Thực thi Tool
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>{testToolModal?.description}</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tham số JSON đầu vào</span>
            <Input.TextArea
              rows={4}
              value={testToolArgsText}
              onChange={(e: any) => setTestToolArgsText(e.target.value)}
              style={{ fontFamily: 'monospace' }}
            />
          </div>
          {testToolResult && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 13, color: testToolResult.ok ? '#16A34A' : '#DC2626' }}>
                {testToolResult.ok ? `Thành công (${testToolResult.durationMs} ms)` : 'Thực thi lỗi'}
              </span>
              <pre style={{ margin: 0, padding: 10, borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)', background: 'var(--bg-surface, #FFFFFF)', maxHeight: 280, overflow: 'auto', fontSize: 12, fontFamily: 'monospace' }}>
                {JSON.stringify(testToolResult, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};

export default AiAgentModule;
