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
  ShopProductSelect,
  ShopSourceFormModal,
  ShopSourceSelect,
} from '../modules/finance/FinanceMasterSelects';
import { PurchaseVoucherModal, type PurchaseVoucherAlertBridge, type PurchaseVoucherInitialPreset } from '../modules/finance/PurchasingModule';
import { InputEInvoiceCreateModal } from '../modules/finance/InputEInvoicePanel';
import { SalesVoucherModal, type SalesVoucherAlertBridge } from '../modules/finance/SalesModule';
import { KTable } from './KTable';
import { DocumentLinkInspectorModal } from './DocumentLinkInspectorModal';
import { HelpGuideButton } from './common/HelpGuideButton';
import { LiveTransformSvgPreview, type LiveTransformSvgPreviewProps } from './common/HelpVisualScene';
import { InlineBankCashSyncModal, parseBankSyncPresetFromRoute } from './InlineBankCashSyncModal';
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
  'create_cash_voucher',
  'create_sales_order',
  'create_purchase_order',
  'create_or_update_contract',
  'create_or_post_input_invoice',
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
  'fix_cash_missing_statement',
  'fix_gl_entry_date',
  'update_digital_cert',
  'update_asset_useful_life',
  'fix_duplicate_employee_phone',
]);

const PER_ITEM_UNIQUE_FIELD_NAMES = new Set([
  'code',
  'transactionDate',
  'docDate',
  'amount',
  'description',
  'issuedDate',
  'totalAmount',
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

function buildLiveTransformPreview(
  prefill: AlertPrefillResponse | null,
  watched: Record<string, any>,
  meta: Record<string, any>,
  sampleItem: AlertPrefillAffectedItem | null,
  selectedCount: number,
  onSetFieldValue: (name: string, value: any) => void,
): LiveTransformSvgPreviewProps | null {
  if (!prefill) return null;
  const kind = prefill.dialogKind || '';
  if (kind === 'navigate_generic_issued' || kind === 'navigate_intermediary_issued') return null;
  const v = { ...meta, ...watched };
  const docCode = sampleItem?.docLines?.[0] || sampleItem?.code || 'Chứng từ đã chọn';
  const countBadge = selectedCount > 1 ? `${selectedCount} mục` : '1 mục';
  const amountText = typeof sampleItem?.amount === 'number' && sampleItem.amount > 0
    ? `${sampleItem.amount.toLocaleString('vi-VN')} đ`
    : (Number(v.amount || v.totalAmount || 0) > 0 ? `${Math.round(Number(v.amount || v.totalAmount)).toLocaleString('vi-VN')} đ` : '');

  if (kind === 'fix_cross_doc_buyer_mismatch') {
    const rawSum = String(sampleItem?.summary || '');
    const mSale = rawSum.match(/Đơn bán:\s*"([^"]+)"/i);
    const mCash = rawSum.match(/Phiếu thu:\s*"([^"]+)"/i);
    const saleName = mSale?.[1] || 'Bán cho người tiêu dùng';
    const cashName = mCash?.[1] || sampleItem?.party || 'Tên người chuyển tiền';
    const strat = String(v.syncStrategy || 'prefer_real_name');
    const chosenName = strat === 'force_consumer'
      ? 'Bán cho người tiêu dùng'
      : strat === 'from_einvoice_or_consumer'
        ? saleName
        : cashName;
    return {
      beforeTitle: 'Đang bị lệch tên',
      beforeBadge: countBadge,
      beforeRows: [
        { label: 'Đơn bán / Hóa đơn', value: saleName, isError: strat !== 'from_einvoice_or_consumer' },
        { label: 'Phiếu thu ngân hàng', value: cashName, isError: strat !== 'prefer_real_name' },
      ],
      afterTitle: 'Sau khi đồng bộ',
      afterBadge: 'Khớp 100%',
      afterRows: [
        { label: 'Đơn bán / Hóa đơn', value: chosenName, isSuccess: true },
        { label: 'Phiếu thu ngân hàng', value: chosenName, isSuccess: true },
      ],
      interactiveChoices: [
        { key: 'prefer_real_name', label: 'Lấy tên người chuyển tiền', active: strat === 'prefer_real_name' },
        { key: 'from_einvoice_or_consumer', label: 'Lấy tên Đơn bán / HĐ', active: strat === 'from_einvoice_or_consumer' },
        { key: 'force_consumer', label: 'Ghi Bán cho người tiêu dùng', active: strat === 'force_consumer' },
      ],
      onSelectChoice: (nextKey) => onSetFieldValue('syncStrategy', nextKey),
    };
  }

  if (kind === 'fix_cash_missing_statement') {
    const mode = String(v.actionMode || 'mark_platform_or_intermediary');
    const afterMap: Record<string, { badge: string; rows: Array<{ label: string; value: string; isSuccess?: boolean }> }> = {
      mark_platform_or_intermediary: {
        badge: 'TK 1388',
        rows: [
          { label: 'Nguồn đối soát', value: 'Ví trung gian / Phí sàn (không cần sao kê NH)', isSuccess: true },
          { label: 'Hạch toán Sổ cái', value: 'Đổi TK 112 sang TK 1388', isSuccess: true },
        ],
      },
      switch_to_petty: {
        badge: 'TK 111',
        rows: [
          { label: 'Nguồn tiền mới', value: 'Quỹ tiền mặt (không qua ngân hàng)', isSuccess: true },
          { label: 'Hạch toán Sổ cái', value: 'Đổi TK 112 sang TK 111', isSuccess: true },
        ],
      },
      mark_debt_offset: {
        badge: 'TK 131/331',
        rows: [
          { label: 'Nguồn đối soát', value: 'Bù trừ công nợ trực tiếp', isSuccess: true },
          { label: 'Hạch toán Sổ cái', value: 'Đổi TK 112 sang công nợ đối trừ', isSuccess: true },
        ],
      },
      link_bank_tx: {
        badge: 'Khớp sao kê',
        rows: [
          { label: 'Sao kê ngân hàng', value: v.bankTxId ? 'Đã gắn giao dịch sao kê tương ứng' : 'Chọn dòng sao kê ở ô bên dưới', isSuccess: true },
          { label: 'Hạch toán Sổ cái', value: 'Giữ nguyên TK 112 (đủ bằng chứng)', isSuccess: true },
        ],
      },
      cancel_voucher: {
        badge: 'Đã hủy',
        rows: [
          { label: 'Trạng thái phiếu', value: 'Chuyển sang Đã hủy', isSuccess: true },
          { label: 'Tác động sổ sách', value: 'Loại khỏi số dư và cảnh báo', isSuccess: true },
        ],
      },
    };
    const picked = afterMap[mode] || afterMap.mark_platform_or_intermediary;
    return {
      beforeTitle: 'Phiếu NH thiếu sao kê',
      beforeBadge: countBadge,
      beforeRows: [
        { label: 'Chứng từ', value: `${docCode}${amountText ? ` (${amountText})` : ''}`, isError: false },
        { label: 'Nguồn hiện tại', value: 'Tiền gửi NH (TK 112) chưa có sao kê', isError: true },
      ],
      afterTitle: 'Sau khi xử lý',
      afterBadge: picked.badge,
      afterRows: picked.rows,
      interactiveChoices: [
        { key: 'mark_platform_or_intermediary', label: 'Phí sàn / Ví trung gian', active: mode === 'mark_platform_or_intermediary' },
        { key: 'switch_to_petty', label: 'Quỹ tiền mặt', active: mode === 'switch_to_petty' },
        { key: 'mark_debt_offset', label: 'Bù trừ công nợ', active: mode === 'mark_debt_offset' },
        { key: 'link_bank_tx', label: 'Gắn sao kê NH', active: mode === 'link_bank_tx' },
      ],
      onSelectChoice: (nextKey) => onSetFieldValue('actionMode', nextKey),
    };
  }

  if (kind === 'assign_shop_source') {
    return {
      beforeTitle: 'Chưa gắn Nguồn thu',
      beforeBadge: countBadge,
      beforeRows: [
        { label: 'Chứng từ', value: `${docCode}${amountText ? ` (${amountText})` : ''}`, isError: false },
        { label: 'Nguồn thu và Sản phẩm', value: 'Chưa xác định (chưa lập nháp HĐĐT)', isError: true },
      ],
      afterTitle: 'Sau khi gắn',
      afterBadge: 'Đồng bộ đủ',
      afterRows: [
        { label: 'Nguồn thu', value: v.shopId ? 'Đã chọn Nguồn thu áp dụng' : 'Chọn Nguồn thu ở ô bên dưới', isSuccess: true },
        { label: 'Sản phẩm và HĐĐT', value: v.productId ? 'Dùng đúng sản phẩm đã chọn + Nháp HĐĐT' : 'Tự động tạo Đơn bán và Nháp HĐĐT', isSuccess: true },
      ],
    };
  }

  if (['fix_einvoice_buyer_name', 'fix_sales_doc_buyer', 'fix_cash_intermediary_buyer', 'fix_crm_intermediary_customer', 'reset_shop_buyer_default'].includes(kind)) {
    const mode = String(v.actionMode || 'replace_buyer');
    const nextBuyer = String(v.buyerName || v.partnerName || v.counterparty || v.defaultBuyerName || 'Bán cho người tiêu dùng').trim() || 'Bán cho người tiêu dùng';
    const isCancelDup = kind === 'fix_sales_doc_buyer' && mode === 'cancel_duplicate';
    const isCrm = kind === 'fix_crm_intermediary_customer';
    return {
      beforeTitle: 'Đang ghi tên trung gian',
      beforeBadge: countBadge,
      beforeRows: [
        { label: 'Chứng từ / Hồ sơ', value: docCode, isError: false },
        { label: isCrm ? 'Phân loại sai' : 'Người mua sai', value: sampleItem?.party || 'Ví điện tử / Cổng trung gian', isError: true },
      ],
      afterTitle: 'Sau khi sửa',
      afterBadge: isCancelDup ? 'Hủy trùng' : 'Đúng luật',
      afterRows: isCancelDup
        ? [
            { label: 'Chứng từ bị trùng', value: docCode, isSuccess: true },
            { label: 'Trạng thái mới', value: 'Đã hủy (không lặp doanh thu)', isSuccess: true },
          ]
        : isCrm
          ? [
              { label: 'Đơn vị trung gian', value: sampleItem?.party || docCode, isSuccess: true },
              { label: 'Phân loại mới', value: 'Đối tác / Nhà cung cấp dịch vụ thanh toán', isSuccess: true },
            ]
          : [
              { label: 'Chứng từ / Nguồn thu', value: docCode, isSuccess: true },
              { label: 'Người mua mới', value: nextBuyer, isSuccess: true },
            ],
      ...(kind === 'fix_sales_doc_buyer'
        ? {
            interactiveChoices: [
              { key: 'replace_buyer', label: 'Đổi sang tên khách chuẩn', active: mode !== 'cancel_duplicate' },
              { key: 'cancel_duplicate', label: 'Hủy đơn bị tạo trùng', active: mode === 'cancel_duplicate' },
            ],
            onSelectChoice: (nextKey: string) => onSetFieldValue('actionMode', nextKey),
          }
        : {}),
    };
  }

  if (kind === 'approve_cash_vouchers' || kind === 'approve_pending_documents' || kind === 'cancel_duplicate_vouchers') {
    const decision = String(v.decision || v.status || (kind === 'cancel_duplicate_vouchers' ? 'Đã hủy' : 'Đã hoàn thành'));
    const decField = (prefill.fields || []).find((f) => f.type === 'select');
    const decOpts = decField?.options || [];
    return {
      beforeTitle: kind === 'cancel_duplicate_vouchers' ? 'Phiếu nghi trùng lặp' : 'Chứng từ chờ duyệt',
      beforeBadge: countBadge,
      beforeRows: [
        { label: 'Chứng từ', value: `${docCode}${amountText ? ` (${amountText})` : ''}`, isError: false },
        { label: 'Trạng thái hiện tại', value: kind === 'cancel_duplicate_vouchers' ? 'Lặp số tiền và ngày' : 'Chờ duyệt (chưa vào báo cáo)', isError: true },
      ],
      afterTitle: 'Sau khi cập nhật',
      afterBadge: 'Đã chốt',
      afterRows: [
        { label: 'Trạng thái mới', value: decOpts.find((o) => o.value === decision)?.label || decision, isSuccess: true },
        { label: 'Đồng bộ Sổ cái', value: decision.includes('hủy') ? 'Gỡ khỏi số dư và doanh thu' : 'Cập nhật ngay vào số dư và báo cáo', isSuccess: true },
      ],
      ...(decField && decOpts.length >= 2 && decOpts.length <= 3
        ? {
            interactiveChoices: decOpts.map((o) => ({ key: o.value, label: o.label, active: decision === o.value })),
            onSelectChoice: (nextKey: string) => onSetFieldValue(decField.name, nextKey),
          }
        : {}),
    };
  }

  if (kind === 'create_cash_voucher') {
    const pm = String(v.paymentMethod || 'Chuyển khoản');
    const typeLabel = v.type === 'Chi' ? 'Phiếu Chi' : 'Phiếu Thu';
    return {
      beforeTitle: 'Chưa ghi sổ Thu chi',
      beforeBadge: countBadge,
      beforeRows: [
        { label: 'Giao dịch gốc', value: `${docCode}${amountText ? ` (${amountText})` : ''}`, isError: false },
        { label: 'Trạng thái sổ', value: 'Chưa lập phiếu và chưa hạch toán', isError: true },
      ],
      afterTitle: 'Sau khi ghi sổ',
      afterBadge: typeLabel,
      afterRows: [
        { label: 'Hình thức', value: pm, isSuccess: true },
        { label: 'Đối tượng và Nguồn thu', value: `${v.counterparty || 'Bán cho người tiêu dùng'}${v.productId ? ' (có SP)' : ''}`, isSuccess: true },
      ],
      interactiveChoices: [
        { key: 'Chuyển khoản', label: 'Chuyển khoản NH', active: pm === 'Chuyển khoản' },
        { key: 'Tiền mặt', label: 'Tiền mặt', active: pm === 'Tiền mặt' },
        { key: 'Ví trung gian / Phí sàn', label: 'Ví trung gian / Phí sàn', active: pm === 'Ví trung gian / Phí sàn' },
        { key: 'Bù trừ công nợ', label: 'Bù trừ công nợ', active: pm === 'Bù trừ công nợ' },
      ],
      onSelectChoice: (nextKey) => onSetFieldValue('paymentMethod', nextKey),
    };
  }

  // Universal dynamic Before -> After SVG fallback for ALL other update dialogs
  const firstSelect = (prefill.fields || []).find((f) => f.type === 'select' && f.options && f.options.length > 0);
  const firstField = firstSelect || (prefill.fields || []).find((f) => !PER_ITEM_UNIQUE_FIELD_NAMES.has(f.name)) || (prefill.fields || [])[0];
  const rawAfterVal = firstField ? v[firstField.name] : '';
  const afterValDisplay = firstSelect
    ? (firstSelect.options?.find((o) => String(o.value) === String(rawAfterVal))?.label || String(rawAfterVal || 'Giá trị đã chọn'))
    : String(rawAfterVal || prefill.submitLabel || 'Giá trị mới');

  return {
    beforeTitle: 'Hiện tại',
    beforeBadge: countBadge,
    beforeRows: [
      { label: 'Chứng từ / Mục', value: `${docCode}${amountText ? ` (${amountText})` : ''}`, isError: false },
      { label: 'Vấn đề đang gặp', value: sampleItem?.issueText || sampleItem?.summary || prefill.problemSummary || 'Cần bổ sung hoặc đồng bộ lại', isError: true },
    ],
    afterTitle: 'Sau khi áp dụng',
    afterBadge: 'Đã xử lý',
    afterRows: [
      { label: firstField?.label || 'Giá trị mới', value: afterValDisplay, isSuccess: true },
      { label: 'Trạng thái cảnh báo', value: 'Tự động cập nhật dữ liệu và đóng cảnh báo', isSuccess: true },
    ],
    ...(firstSelect && firstSelect.options && firstSelect.options.length >= 2 && firstSelect.options.length <= 3
      ? {
          interactiveChoices: firstSelect.options.map((o) => ({
            key: String(o.value),
            label: o.label,
            active: String(rawAfterVal) === String(o.value),
          })),
          onSelectChoice: (nextKey: string) => onSetFieldValue(firstSelect.name, nextKey),
        }
      : {}),
  };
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
  const [bankSyncState, setBankSyncState] = useState<{ open: boolean; transferType: 'all' | 'in' | 'out'; bankAccountId?: string }>({
    open: false,
    transferType: 'all',
  });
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
  const [stepMode, setStepMode] = useState(false);

  // Per-dialog evidence state (reset on every new item in queue)
  const [uploadedAttachments, setUploadedAttachments] = useState<AlertEvidenceAttachmentRecord[]>([]);
  const [linkedEvidenceId, setLinkedEvidenceId] = useState<string>('');
  const [evidenceDocumentNumber, setEvidenceDocumentNumber] = useState<string>('');
  const [evidenceNote, setEvidenceNote] = useState<string>('');
  const [buyerFieldWarning, setBuyerFieldWarning] = useState<string>('');

  // Reused REAL original module dialogs when opening single-item Sửa / Thêm from Alerts (zero duplicate dialogs)
  const [nativePurchaseModal, setNativePurchaseModal] = useState<{
    open: boolean;
    item?: AlertPrefillAffectedItem | null;
    preset?: PurchaseVoucherInitialPreset | null;
    bridge?: PurchaseVoucherAlertBridge | null;
  }>({ open: false });
  const [nativeInputInvModal, setNativeInputInvModal] = useState<{
    open: boolean;
    item?: AlertPrefillAffectedItem | null;
    preset?: any;
    headline?: string;
  }>({ open: false });
  const [nativeSalesModal, setNativeSalesModal] = useState<{
    open: boolean;
    item?: AlertPrefillAffectedItem | null;
    preset?: any;
    bridge?: SalesVoucherAlertBridge | null;
  }>({ open: false });
  const [nativeShopModalOpen, setNativeShopModalOpen] = useState(false);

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
    setNativePurchaseModal({ open: false });
    setNativeInputInvModal({ open: false });
    setNativeSalesModal({ open: false });
    setNativeShopModalOpen(false);
    resetEvidenceState();
    const allIds = (data.affectedItems || []).map((it) => String(it?.id || '')).filter(Boolean);
    setCheckedItemIds(allIds);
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
  const isSharedBulk = !stepMode && (prefill?.resolveMode === 'bulk_shared' || SHARED_BULK_DIALOG_KINDS.has(prefill?.dialogKind || ''));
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

    // Reuse REAL original module dialogs for single-item creation/editing instead of stripped-down duplicate forms
    if (itemsToProcess.length === 1) {
      const single = itemsToProcess[0];
      const v = single?.values || prefill.initialValues || {};
      const itemCode = single.docLines?.[0] || single.code || single.label || '';
      const amtStr = typeof single.amount === 'number' && single.amount > 0 ? ` - ${single.amount.toLocaleString('vi-VN')} đ` : '';
      const dateStr = single.date ? ` (${formatDateVnDisplay(single.date)})` : '';
      const headline = `${itemCode}${dateStr}${amtStr}`;

      if (prefill.dialogKind === 'create_purchase_order') {
        const cashId = single.entityType === 'cash_transaction'
          ? single.entityId
          : (String(v.sourceEntityType || '') === 'cash_transaction' ? String(v.sourceEntityId || '') : '');
        const purpose = String(v.purpose || '');
        setViewingItem(null);
        setNativePurchaseModal({
          open: true,
          item: single,
          preset: {
            subtype: 'Hóa đơn đầu vào',
            partnerName: String(v.partnerName || single.party || '').replace(/^(Đối tác nhận tiền|Chưa ghi.*)$/i, '').trim(),
            description: String(v.description || single.summary || ''),
            documentDate: String(v.docDate || single.date || ''),
            subTotal: Math.max(0, Math.round(Number(v.amount || single.amount || 0))),
            vatRate: 0,
            purchaseMode: purpose === 'inventory' ? 'domestic_stock' : 'domestic_non_stock',
            expenseAccount: purpose === 'fixed_asset' ? '211' : '6427',
            invoiceMode: 'with_invoice',
            status: 'Đã nhận hàng',
          },
          bridge: {
            alertId: activeAlertId || prefill.alert.id,
            alertCode: prefill.alert.alertCode,
            sourceCashId: cashId || undefined,
            sourceCashLabel: headline,
            requiresEvidence: Boolean(prefill.complianceGuide?.requiresEvidence),
            existingEvidenceOptions: prefill.existingEvidenceOptions || [],
          },
        });
        return;
      }

      if (prefill.dialogKind === 'create_or_post_input_invoice') {
        const cashId = single.entityType === 'cash_transaction' ? single.entityId : String(v.cashTransactionId || '');
        const bankTxId = single.entityType === 'bank_transaction' ? single.entityId : String(v.bankTxId || '');
        const total = Math.max(0, Math.round(Number(v.totalAmount || v.amount || single.amount || 0)));
        const rate = Number(v.vatRate ?? 8);
        const subtotal = rate > 0 && total > 0 ? Math.round(total / (1 + rate / 100)) : total;
        setViewingItem(null);
        setNativeInputInvModal({
          open: true,
          item: single,
          headline,
          preset: {
            invoiceSeries: String(v.invoiceSeries || '1C26T'),
            invoiceNumber: String(v.invoiceNumber || ''),
            invoiceDate: String(v.issuedDate || single.date || ''),
            sellerName: String(v.sellerName || single.party || '').replace(/^(Đối tác nhận tiền|Chưa ghi.*)$/i, '').trim(),
            sellerTaxCode: String(v.sellerTaxCode || ''),
            subtotalAmount: subtotal,
            vatRate: rate,
            paymentMethod: 'CK',
            expenseAccount: '6427',
            notes: String(v.note || single.summary || ''),
            cashTransactionId: cashId || undefined,
            bankTxId: bankTxId || undefined,
          },
        });
        return;
      }

      if (prefill.dialogKind === 'create_sales_order') {
        const cashId = single.entityType === 'cash_transaction'
          ? single.entityId
          : (String(v.sourceEntityType || '') === 'cash_transaction' ? String(v.sourceEntityId || '') : '');
        const total = Math.max(0, Math.round(Number(v.amount || single.amount || 0)));
        setViewingItem(null);
        setNativeSalesModal({
          open: true,
          item: single,
          preset: {
            subtype: 'Đơn bán hàng',
            partnerName: String(v.partnerName || single.party || 'Bán cho người tiêu dùng'),
            description: String(v.description || single.summary || ''),
            documentDate: String(v.docDate || single.date || ''),
            subTotal: total,
            vatRate: 0,
            shopId: String(v.shopId || ''),
            productId: String(v.productId || ''),
            status: 'Đã duyệt',
          },
          bridge: {
            alertId: activeAlertId || prefill.alert.id,
            alertCode: prefill.alert.alertCode,
            sourceCashId: cashId || undefined,
            sourceCashLabel: headline,
          },
        });
        return;
      }
    }

    resetEvidenceState();
    setStepMode(false);
    setActionQueue(itemsToProcess);
    setQueueIndex(0);
    if (itemsToProcess.length > 1 && (prefill?.resolveMode === 'bulk_shared' || SHARED_BULK_DIALOG_KINDS.has(prefill?.dialogKind || ''))) {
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
    const syncPreset = parseBankSyncPresetFromRoute(targetRoute);
    if (syncPreset) {
      onClose();
      setBankSyncState({
        open: true,
        transferType: syncPreset.transferType,
        bankAccountId: syncPreset.bankAccountId,
      });
      return;
    }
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
      const targetVals = isSharedBulk && actionQueue.length > 1
        ? (prefill.initialValues || actionQueue[0]?.values || {})
        : (actionQueue[queueIndex]?.values || actionQueue[0]?.values || prefill.initialValues || {});
      form.resetFields();
      form.setFieldsValue(targetVals);
      setMetaValues(targetVals);
      setWatchedFormValues(targetVals);
      const candidateBuyer = String(targetVals.partnerName || targetVals.buyerName || targetVals.counterparty || '');
      setBuyerFieldWarning(isIntermediaryClient(candidateBuyer) ? candidateBuyer : '');
    }
  }, [open, actionDialogOpen, queueIndex, activeAlertId, stepMode]);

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
    const isBatchSharedPerItem = isSharedBulk && actionQueue.length > 1 && [
      'create_cash_voucher',
      'create_sales_order',
      'create_purchase_order',
      'create_or_post_input_invoice',
    ].includes(kind);
    return fields.filter((field) => {
      if (isBatchSharedPerItem && PER_ITEM_UNIQUE_FIELD_NAMES.has(field.name)) {
        return false;
      }
      if (kind === 'fix_sales_doc_buyer' && field.name === 'partnerName') {
        const mode = watchedFormValues.actionMode ?? metaValues.actionMode;
        if (mode === 'cancel_duplicate') return false;
      }
      if (kind === 'create_cash_voucher' && field.name === 'bankAccountId') {
        const pm = watchedFormValues.paymentMethod ?? metaValues.paymentMethod;
        if (pm === 'Tiền mặt' || pm === 'Ví trung gian / Phí sàn' || pm === 'Bù trừ công nợ') return false;
      }
      if (kind === 'fix_cash_missing_statement' && field.name === 'bankTxId') {
        const mode = watchedFormValues.actionMode ?? metaValues.actionMode;
        if (mode !== 'link_bank_tx') return false;
      }
      return true;
    });
  }, [prefill?.fields, prefill?.dialogKind, watchedFormValues, metaValues, isSharedBulk, actionQueue.length]);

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
          onChange={(sid) => {
            form.setFieldsValue({ [field.name]: sid || '', productId: '' });
            setWatchedFormValues((prev) => ({ ...prev, [field.name]: sid || '', productId: '' }));
          }}
        />
      );
    }
    if (field.type === 'product_select') {
      const currentShopId = String(watchedFormValues.shopId || metaValues.shopId || '');
      return (
        <ShopProductSelect
          shopId={currentShopId}
          disabled={field.disabled}
          placeholder={field.placeholder || 'Chọn sản phẩm thuộc nguồn thu'}
          onChange={(pid) => {
            form.setFieldsValue({ [field.name]: pid || '' });
            setWatchedFormValues((prev) => ({ ...prev, [field.name]: pid || '' }));
          }}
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
    const headlineItem = currentQueueItem || (actionQueue.length === 1 ? actionQueue[0] : null);
    const itemHeadline = headlineItem
      ? (headlineItem.docLines && headlineItem.docLines.length > 0
        ? headlineItem.docLines.join(' / ')
        : (headlineItem.code || headlineItem.label))
      : '';
    const singleFormNote = !hasListMode ? (prefill.problemSummary || prefill.hint || prefill.alert.message) : '';
    const livePreviewProps = buildLiveTransformPreview(
      prefill,
      watchedFormValues,
      metaValues,
      headlineItem || sampleHelpItem,
      hasListMode ? (isSharedBulk ? actionQueue.length : 1) : 1,
      (fieldName, fieldVal) => {
        form.setFieldsValue({ [fieldName]: fieldVal });
        setWatchedFormValues((prev) => ({ ...prev, [fieldName]: fieldVal }));
      },
    );
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0, maxWidth: '100%' }}>
        {headlineItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, lineHeight: 1.45 }}>
            <div style={{ fontSize: 13.5, color: '#0F172A' }}>
              {itemHeadline}
              {headlineItem.date ? ` (${formatDateVnDisplay(headlineItem.date)})` : ''}
              {typeof headlineItem.amount === 'number' && headlineItem.amount > 0
                ? ` - ${headlineItem.amount.toLocaleString('vi-VN')} đ`
                : ''}
            </div>
            {headlineItem.issueText && (headlineItem.severity === 'error' || headlineItem.severity === 'blocker') && (
              <div style={{ fontSize: 12.5, color: '#B91C1C' }}>
                {headlineItem.issueText}
              </div>
            )}
          </div>
        )}

        {livePreviewProps && <LiveTransformSvgPreview {...livePreviewProps} />}

        {singleFormNote && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            {prefill.dialogKind === 'create_shop_source' ? (
              <Button
                htmlType="button"
                onClick={() => setNativeShopModalOpen(true)}
              >
                Mở đầy đủ cấu hình Nguồn thu
              </Button>
            ) : <span />}
            <HelpGuideButton
              guideKey={prefill.dialogKind}
              title={(prefill.dialogTitle || alert?.title || 'Hướng dẫn').replace(/\s*\([^)]*\)\s*$/, '').trim()}
              summary={singleFormNote}
              liveContext={dynamicHelpContext}
            />
          </div>
        )}

        {requiresEvidence && !isNavOnly && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, gridColumn: hasSavedEvidenceChoices ? undefined : '1 / -1' }}>
                <span style={{ fontSize: 13, color: '#334155' }}>
                  {isPurchaseInvoiceMode ? 'Hóa đơn mua hàng *' : 'Tệp chứng từ *'}
                </span>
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
                    Chọn tệp
                  </Button>
                  <span style={{ fontSize: 12, color: '#64748B' }}>
                    PDF, XML, ảnh (tối đa 10 MB)
                  </span>
                </div>
              </div>

              {hasSavedEvidenceChoices && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: 13, color: '#334155' }}>Hoặc chọn hóa đơn đã lưu</span>
                  <Select
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    value={linkedEvidenceId || undefined}
                    placeholder="Chọn hóa đơn"
                    options={existingEvidenceOptions}
                    onChange={(val: string) => setLinkedEvidenceId(val || '')}
                  />
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 13, color: '#334155' }}>Số hóa đơn</span>
                <Input
                  value={evidenceDocumentNumber}
                  placeholder="Nhập số hóa đơn"
                  onChange={(e) => setEvidenceDocumentNumber(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 13, color: '#334155' }}>Ghi chú</span>
                <Input
                  value={evidenceNote}
                  placeholder="Ghi chú"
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
            message={`Không dùng "${buyerFieldWarning}" làm khách hàng: đổi sang "Bán cho người tiêu dùng" hoặc tên khách hàng thật.`}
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
      ? `Sửa ${selectedCount} mục đã chọn`
      : (prefill?.submitLabel || 'Sửa');

  const baseActionTitle = displayTitle.replace(/\s*\([^)]*\)\s*$/, '').trim() || displayTitle;
  const actionDialogTitle = !isSharedBulk && actionQueue.length > 1
    ? `${baseActionTitle} (${queueIndex + 1}/${actionQueue.length})`
    : isSharedBulk && actionQueue.length > 1
      ? `${baseActionTitle} (${actionQueue.length} mục đã chọn)`
      : displayTitle;

  const actionSubmitLabel = !isSharedBulk && actionQueue.length > 1
    ? (queueIndex + 1 < actionQueue.length
        ? `Lưu mục ${queueIndex + 1}/${actionQueue.length} và tiếp`
        : `Lưu mục cuối (${actionQueue.length}/${actionQueue.length})`)
    : isSharedBulk && actionQueue.length > 1
      ? `Áp dụng cho ${actionQueue.length} mục`
      : (prefill?.submitLabel || 'Lưu');

  const hideSeparatePartyColumn = prefill?.dialogKind === 'fix_cross_doc_buyer_mismatch';
  const showPartyColumn = !hideSeparatePartyColumn && affectedItems.some((it) => Boolean(String(it.party || '').trim()));

  const sampleHelpItem = currentQueueItem || actionQueue[0] || affectedItems.find((it) => checkedItemIds.includes(it.id)) || affectedItems[0] || null;
  const dynamicHelpContext = useMemo(() => {
    if (!prefill) return undefined;
    const isUploadDialog = prefill.dialogKind === 'create_purchase_order' || prefill.dialogKind === 'create_or_post_input_invoice';
    const firstField = (prefill.fields || []).find((f) => !PER_ITEM_UNIQUE_FIELD_NAMES.has(f.name)) || (prefill.fields || [])[0];
    const firstOpt = firstField?.options?.[0]?.label;
    return {
      screenTitle: (prefill.dialogTitle || alert?.title || 'Xử lý cảnh báo').replace(/\s*\([^)]*\)\s*$/, '').trim(),
      docCode: sampleHelpItem?.docLines?.[0] || sampleHelpItem?.code || undefined,
      wrongLabel: sampleHelpItem?.party ? 'Đang ghi trên chứng từ' : 'Nội dung đang bị cảnh báo',
      wrongValue: sampleHelpItem?.summary || sampleHelpItem?.issueText || sampleHelpItem?.party || undefined,
      rightValue: sampleHelpItem?.fixPreview || firstOpt || undefined,
      amountText: typeof sampleHelpItem?.amount === 'number' && sampleHelpItem.amount > 0
        ? `${sampleHelpItem.amount.toLocaleString('vi-VN')} ₫`
        : undefined,
      fieldLabel: isUploadDialog ? 'Hóa đơn mua hàng' : (firstField?.label || undefined),
      fieldValue: isUploadDialog ? 'Chọn tệp PDF / XML hoặc ảnh hóa đơn' : (firstOpt || undefined),
      primaryActionLabel: actionDialogOpen ? actionSubmitLabel : listPrimaryLabel,
    };
  }, [prefill, alert?.title, sampleHelpItem, actionDialogOpen, actionSubmitLabel, listPrimaryLabel]);

  const tableColumns = [
    {
      title: 'Chứng từ',
      key: 'code',
      width: 195,
      render: (_: any, row: AlertPrefillAffectedItem) => {
        const lines = Array.isArray(row.docLines) && row.docLines.length > 0
          ? row.docLines
          : [row.code || row.id];
        const dateVn = formatDateVnDisplay(row.date);
        const subMeta = [dateVn, row.evidenceSummary].filter(Boolean).join(', ');
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, whiteSpace: 'normal', overflowWrap: 'break-word', wordBreak: 'normal' }}>
            {lines.map((line, idx) => (
              <span
                key={idx}
                style={{
                  color: idx === 0 ? '#009688' : '#334155',
                  fontSize: 13,
                  lineHeight: 1.35,
                }}
              >
                {line}
              </span>
            ))}
            {subMeta && (
              <span style={{ fontSize: 12, color: '#64748B', lineHeight: 1.3 }}>
                {subMeta}
              </span>
            )}
          </div>
        );
      },
    },
    ...(showPartyColumn ? [{
      title: 'Đối tượng',
      key: 'party',
      width: 145,
      render: (_: any, row: AlertPrefillAffectedItem) => {
        const badInter = isIntermediaryClient(row.party || '');
        const isUnset = !row.party || row.party === 'Chưa ghi tên người bán' || row.party === 'Chưa ghi' || row.party === 'Đối tác nhận tiền';
        return (
          <span style={{ color: badInter ? '#B91C1C' : isUnset ? '#64748B' : '#0F172A', fontSize: 13, lineHeight: 1.35, whiteSpace: 'normal', overflowWrap: 'break-word', wordBreak: 'normal' }}>
            {!isUnset ? row.party : 'Chưa ghi'}
          </span>
        );
      },
    }] : []),
    {
      title: 'Nội dung',
      key: 'summary',
      render: (_: any, row: AlertPrefillAffectedItem) => {
        const issue = String(row.issueText || '').trim();
        const fix = String(row.fixPreview || '').trim();
        const isRed = row.severity === 'error' || row.severity === 'blocker';
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 160, whiteSpace: 'normal', overflowWrap: 'break-word', wordBreak: 'normal', lineHeight: 1.4 }}>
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
      width: 108,
      render: (v: number | undefined) => (
        <span style={{ fontSize: 13, color: '#0F172A', whiteSpace: 'nowrap' }}>
          {typeof v === 'number' && v > 0 ? `${v.toLocaleString('vi-VN')} đ` : '-'}
        </span>
      ),
    }] : []),
    {
      title: 'Thao tác',
      key: 'actions',
      width: 158,
      render: (_: any, row: AlertPrefillAffectedItem) => (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, whiteSpace: 'nowrap' }}>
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
              Sửa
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
        open={open && !(prefill && !hasListMode && prefill.dialogKind === 'create_shop_source')}
        title={displayTitle}
        width={hasListMode ? 1180 : 780}
        autoCloseAfterSubmit={false}
        onCancel={onClose}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {prefill?.nativeDialogRoute && (
                <Button icon={<ExportOutlined />} onClick={() => openRouteTarget(prefill.nativeDialogRoute!)}>
                  {prefill.nativeDialogLabel || 'Mở giao diện thu chi NH'}
                </Button>
              )}
              {targetRoute && targetRoute !== prefill?.nativeDialogRoute && (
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, maxWidth: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0, maxWidth: '100%' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Button onClick={toggleSelectAllFiltered}>
                    {allFilteredChecked ? `Bỏ chọn (${filteredItems.length})` : `Chọn tất cả (${filteredItems.length})`}
                  </Button>
                  <span style={{ fontSize: 13, color: '#475569' }}>
                    Đã chọn {selectedCount} / {totalAffectedCount}
                  </span>
                  <HelpGuideButton
                    guideKey={prefill.dialogKind}
                    title={baseActionTitle}
                    summary={prefill.problemSummary || prefill.alert.message}
                    liveContext={dynamicHelpContext}
                  />
                </div>
                <Input
                  prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
                  placeholder="Tìm mã, khách hàng, nội dung..."
                  value={itemSearch}
                  onChange={(e) => { setItemSearch(e.target.value); setTablePage(1); }}
                  style={{ width: 260, maxWidth: '100%' }}
                  allowClear
                />
              </div>

              <div className="transparent-table-card" style={{ width: '100%', maxWidth: '100%', minWidth: 0 }}>
                <KTable
                  rowKey="id"
                  dataSource={pagedItems}
                  columns={tableColumns}
                  pagination={false}
                  scroll={{ x: 760 }}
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
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <Button
                disabled={saving}
                onClick={() => {
                  setActionDialogOpen(false);
                  setStepMode(false);
                  resetEvidenceState();
                }}
              >
                Quay lại danh sách
              </Button>
              {prefill && (
                <HelpGuideButton
                  guideKey={prefill.dialogKind}
                  title={baseActionTitle}
                  summary={prefill.problemSummary || prefill.alert.message}
                  liveContext={dynamicHelpContext}
                />
              )}
              {prefill?.nativeDialogRoute && (
                <Button disabled={saving} icon={<ExportOutlined />} onClick={() => openRouteTarget(prefill.nativeDialogRoute!)}>
                  {prefill.nativeDialogLabel || 'Mở giao diện thu chi NH'}
                </Button>
              )}
              {isSharedBulk && actionQueue.length > 1 && ['create_cash_voucher', 'create_sales_order', 'create_purchase_order', 'create_or_post_input_invoice'].includes(prefill?.dialogKind || '') && (
                <Button disabled={saving} onClick={() => { setQueueIndex(0); setStepMode(true); }}>
                  Sửa từng mục
                </Button>
              )}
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

      {/* Reused REAL original module modals for single-item resolution */}
      <PurchaseVoucherModal
        open={open && nativePurchaseModal.open}
        initialPreset={nativePurchaseModal.preset || null}
        alertBridge={nativePurchaseModal.bridge || null}
        onCancel={() => setNativePurchaseModal({ open: false })}
        onSaved={() => {
          const doneId = nativePurchaseModal.item?.id;
          setNativePurchaseModal({ open: false });
          void dataService.refreshNotifications();
          onResolved();
          if (doneId) {
            const remaining = affectedItems.filter((it) => it.id !== doneId);
            setPrefill((prev) => prev ? { ...prev, affectedItems: remaining, totalAffectedCount: Math.max(0, (prev.totalAffectedCount ?? prev.affectedItems.length) - 1) } : prev);
            setCheckedItemIds((prev) => prev.filter((id) => id !== doneId));
            if (remaining.length === 0) onClose();
          }
        }}
      />

      <InputEInvoiceCreateModal
        open={open && nativeInputInvModal.open}
        initialPreset={nativeInputInvModal.preset}
        sourceHeadline={nativeInputInvModal.headline}
        onCancel={() => setNativeInputInvModal({ open: false })}
        onSaved={() => {
          const doneId = nativeInputInvModal.item?.id;
          setNativeInputInvModal({ open: false });
          void dataService.refreshNotifications();
          onResolved();
          if (doneId) {
            const remaining = affectedItems.filter((it) => it.id !== doneId);
            setPrefill((prev) => prev ? { ...prev, affectedItems: remaining, totalAffectedCount: Math.max(0, (prev.totalAffectedCount ?? prev.affectedItems.length) - 1) } : prev);
            setCheckedItemIds((prev) => prev.filter((id) => id !== doneId));
            if (remaining.length === 0) onClose();
          }
        }}
      />

      <SalesVoucherModal
        open={open && nativeSalesModal.open}
        initialPreset={nativeSalesModal.preset || null}
        alertBridge={nativeSalesModal.bridge || null}
        onCancel={() => setNativeSalesModal({ open: false })}
        onSaved={() => {
          const doneId = nativeSalesModal.item?.id;
          setNativeSalesModal({ open: false });
          void dataService.refreshNotifications();
          onResolved();
          if (doneId) {
            const remaining = affectedItems.filter((it) => it.id !== doneId);
            setPrefill((prev) => prev ? { ...prev, affectedItems: remaining, totalAffectedCount: Math.max(0, (prev.totalAffectedCount ?? prev.affectedItems.length) - 1) } : prev);
            setCheckedItemIds((prev) => prev.filter((id) => id !== doneId));
            if (remaining.length === 0) onClose();
          }
        }}
      />

      <ShopSourceFormModal
        open={open && (nativeShopModalOpen || Boolean(prefill && !hasListMode && prefill.dialogKind === 'create_shop_source'))}
        onCancel={() => {
          setNativeShopModalOpen(false);
          if (prefill && !hasListMode && prefill.dialogKind === 'create_shop_source') {
            onClose();
          }
        }}
        onSaved={async () => {
          setNativeShopModalOpen(false);
          await alertsApi.evaluate().catch(() => {});
          emitLocalDomainInvalidation(['alerts', 'shops', 'einvoices', 'cash', 'bank', 'sales', 'overviews']);
          void dataService.refreshNotifications();
          onResolved();
          onClose();
        }}
      />

      <DocumentLinkInspectorModal
        open={Boolean(inspectLinkTarget)}
        entityType={inspectLinkTarget?.entityType || ''}
        entityId={inspectLinkTarget?.entityId || ''}
        title={inspectLinkTarget?.title}
        onClose={() => setInspectLinkTarget(null)}
      />

      <InlineBankCashSyncModal
        open={bankSyncState.open}
        transferType={bankSyncState.transferType}
        bankAccountId={bankSyncState.bankAccountId}
        onClose={() => setBankSyncState((prev) => ({ ...prev, open: false }))}
        onPosted={() => {
          void dataService.refreshNotifications();
          onResolved();
        }}
        onOpenSettings={(tab) => {
          setBankSyncState((prev) => ({ ...prev, open: false }));
          const settingsRoute = tab ? `/admin/finance/cash/settings?tab=${tab}` : '/admin/finance/cash/settings';
          if (onOpenRoute) onOpenRoute(settingsRoute);
          else navigate(settingsRoute);
        }}
      />
    </>
  );
};
